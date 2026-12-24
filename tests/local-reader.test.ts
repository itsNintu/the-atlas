import {App} from "../src/app.ts";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {at,companionFixture} from "./companion-fixture.ts";
import {expect,test} from "bun:test";
import {once} from "node:events";
import {chmodSync,mkdirSync,mkdtempSync,realpathSync,rmSync} from "node:fs";
import {createServer,type Socket} from "node:net";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {configuredReader,localReader} from "../src/local-reader.ts";

const unix=test.skipIf(process.platform==="win32");
const request={kind:"topics",query:"Should we plant bluebells?",texts:["bluebells","iris"]} as const;
const allow=()=>true;

// Use a real private Unix socket. Collect exactly what crossed the wire,
// including partial writes, without an HTTP server or a model.
async function fixture(run:(path:string,received:string[],answer:(fn:(peer:Socket)=>void)=>void)=>Promise<void>){
  const root=mkdtempSync(join(realpathSync(tmpdir()),"atlas-local-"));
  const dir=join(root,"p"), path=join(dir,"r");
  const received:string[]=[], peers=new Set<Socket>();
  let answer=(peer:Socket)=>{peer.end("[12,-3]\n")};
  const server=createServer(peer=>{
    peers.add(peer);
    peer.once("close",()=>peers.delete(peer));
    peer.on("error",()=>peer.destroy());
    peer.on("data",data=>{
      const chunk=data.toString();
      received.push(chunk);
      if (chunk.includes("\n")) answer(peer);
    });
  });
  try {
    mkdirSync(dir,{mode:0o700});
    const listening=once(server,"listening");
    server.listen(path);
    await listening;
    chmodSync(path,0o600);
    await run(path,received,fn=>{answer=fn});
  } finally {
    for(const peer of peers)peer.destroy();
    await new Promise<void>(done=>server.close(()=>done()));
    rmSync(root,{recursive:true,force:true});
  }
}

unix("the local reader sends a single framed comparison and reassembles split scores",async()=>{
  await fixture(async(path,received,answer)=>{
    answer(peer=>{peer.write("[12,"); setImmediate(()=>peer.end("-3]\n"))});
    expect(await localReader(path,500,allow).score(request,allow)).toEqual([12,-3]);
    expect(received.join("")).toBe(JSON.stringify(request)+"\n");
  });
});

unix("the live check at connect can withdraw permission before a byte is sent",async()=>{
  await fixture(async(path,received)=>{
    const reader=localReader(path,500,allow);
    let permitted=true,checks=0;
    const pending=reader.score(request,()=>{checks++; return permitted});
    permitted=false;
    expect(await pending).toBeUndefined();
    expect(checks).toBe(1);
    expect(await reader.score(request,()=>{throw Error("permission changed")})).toBeUndefined();
    expect(await reader.score(request,allow)).toEqual([12,-3]);
    expect(received.join("")).toBe(JSON.stringify(request)+"\n");
  });
});

unix("the local reader checks socket and parent permissions again on connect",async()=>{
  await fixture(async(path,received)=>{
    const reader=localReader(path,500,allow), dir=join(path,"..");
    const pending=reader.score(request,allow);
    chmodSync(path,0o660);
    expect(await pending).toBeUndefined();
    expect(await reader.score(request,allow)).toBeUndefined();
    chmodSync(path,0o600);
    chmodSync(dir,0o710);
    expect(await reader.score(request,allow)).toBeUndefined();
    chmodSync(dir,0o700);
    expect(await reader.score({...request,query:"é".repeat(6200)},allow)).toBeUndefined();
    expect(await reader.score(request,allow)).toEqual([12,-3]);
    expect(received.join("")).toBe(JSON.stringify(request)+"\n");
  });
});

unix("invalid, oversized, incomplete and disconnected replies produce no scores",async()=>{
  await fixture(async(path,received,answer)=>{
    const reader=localReader(path,500,allow);
    const replies=["","[1,","[1,2]","[0]\n","null\n",'["12",1]\n',"[999,0]\n",
      "[1e500,2]\n","[12,-3] extra\n"," ".repeat(181)+"[12,-3]\n"];
    for(const body of replies){
      answer(peer=>peer.end(body));
      expect(await reader.score(request,allow)).toBeUndefined();
    }
    expect(received.join("")).toBe((JSON.stringify(request)+"\n").repeat(replies.length));
  });
});

unix("the local deadline covers permission checks, silence and late replies",async()=>{
  await fixture(async(path,received,answer)=>{
    // Block queued timers to exercise the absolute deadline too.
    const short=localReader(path,20,allow);
    let checks=0;
    const late=short.score(request,()=>{checks++; return true});
    Bun.sleepSync(35);
    expect(await late).toBeUndefined();
    expect(checks).toBe(0);
    expect(await short.score(request,()=>{Bun.sleepSync(35); return true})).toBeUndefined();
    const reader=localReader(path,100,allow);
    answer(()=>{});
    expect(await reader.score(request,allow)).toBeUndefined();
    answer(peer=>{Bun.sleepSync(120); peer.end("[12,-3]\n")});
    expect(await reader.score(request,allow)).toBeUndefined();
    expect(received.join("")).toBe((JSON.stringify(request)+"\n").repeat(2));
  });
});

unix("the local reader skips a third concurrent request and reuses released capacity",async()=>{
  await fixture(async(path,received)=>{
    const reader=localReader(path,500,allow);
    const first=reader.score(request,allow), second=reader.score(request,allow);
    expect(await reader.score({...request,query:"Third?"},allow)).toBeUndefined();
    expect(await Promise.all([first,second])).toEqual([[12,-3],[12,-3]]);
    expect(await reader.score(request,allow)).toEqual([12,-3]);
    expect(received.join("")).toBe((JSON.stringify(request)+"\n").repeat(3));
  });
});


test("reader startup requires an explicit socket and exact workspace and agent",()=>{
  expect(configuredReader({})).toBeUndefined();
  const config={
    THE_ATLAS_READER_SOCKET:"/tmp/atlas-reader-user/test.sock",
    THE_ATLAS_READER_AGENTS:"ws_sun/wren, ws_moon/swift",
    THE_ATLAS_READER_WAIT_MS:"50",
  };
  const reader=configuredReader(config)!;
  expect(reader.enabled("ws_sun","wren")).toBe(true);
  expect(reader.enabled("ws_moon","swift")).toBe(true);
  expect(reader.enabled("ws_sun","swift")).toBe(false);
  for(const list of ["*", "wren", "ws_sun/*","","ws_moon/swift,wren"])
    expect(()=>configuredReader({...config,THE_ATLAS_READER_AGENTS:list})).toThrow();
  for(const duration of ["", "NaN","0","-3","3.2","501"])
    expect(()=>configuredReader({...config,THE_ATLAS_READER_WAIT_MS:duration})).toThrow();
  for(const path of ["./test.sock","https://example.invalid","/tmp/"+"a".repeat(105)])
    expect(()=>configuredReader({...config,THE_ATLAS_READER_SOCKET:path})).toThrow();
  config.THE_ATLAS_READER_AGENTS="ws_moon/swift";
  expect(reader.enabled("ws_sun","wren")).toBe(false);
  config.THE_ATLAS_READER_SOCKET="";
  expect(reader.enabled("ws_moon","swift")).toBe(false);
});

unix("a canceled REST or MCP request cannot start a pending comparison at connect",async()=>{
  await fixture(async(path,received,answer)=>{
    const f=companionFixture(),app=new App(f.store);
    app.memory=f.memory;
    const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    try {
      const blue="I left the blue mug on the kitchen table because I wanted to remember to wash it.";
      f.seed("blue",at(2),blue,{predicate:"personal_moment"});
      const query="Why did I leave the blue mug on the table?", thread_id="home";
      const local=localReader(path,500,allow);
      let controller:AbortController|undefined;
      let attempts=0;
      f.memory.reader={enabled:allow,async score(r,permitted) {
        attempts++;
        const pending=local.score(r,permitted);
        controller?.abort();
        return pending;
      }};
      answer(peer=>peer.end("[15]\n"));
      const rest=()=>app.fetch(new Request("https://example.invalid/v1/recall", {
        signal:controller?.signal,method:"POST",
        headers:{Authorization:"Bearer "+f.owner.token,"Content-Type":"application/json"},
        body:JSON.stringify({query,thread_id,agent_id:"wren",companion:true,unverified_speaker:false,
          companion_details:true,embedding_wait_ms:0}),
      }));
      controller=new AbortController();
      expect((await rest()).status).toBe(409);
      expect(attempts).toBe(1);
      controller=new AbortController();
      const responses:Promise<Response>[]=[];
      const client=atlasCompanion({
        endpoint:"https://example.invalid/mcp",token:f.owner.token,companion:true,companion_details:true,
        embedding_wait_ms:0,fetch(request:Request) {
          const result=app.fetch(request);
          responses.push(result);
          return result;
        },
      });
      await expect(client.beforeTurn({query,thread_id},controller.signal)).rejects.toMatchObject({code:"transport"});
      await Promise.all(responses);
      expect(attempts).toBe(2);
      expect(received).toEqual([]);
      controller=undefined;
      expect((await rest()).status).toBe(200);
      expect(attempts).toBe(3);
      expect(received).toEqual([JSON.stringify({kind:"account",query,texts:[blue]})+"\n"]);
    } finally {
      f.store.close();
      if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
      else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    }
  });
});
