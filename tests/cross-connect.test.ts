import {test,expect} from "bun:test";
import {join} from "node:path";
import {statSync} from "node:fs";
import {lab,first,at,question,other,script,second,willow} from "./connect-lab.ts";
import {memoryTokens} from "../src/memory.ts";
import {PROTOCOL} from "../plugins/atlas-memory/scripts/wire.ts";
import {enroll} from "../plugins/atlas-memory/scripts/client.ts";

test("cross-connector disk path carries source, certainty and time within the actual injected budget",async()=>{
  const f=await lab();
  try{
    const a=await f.bind("hermes"),b=await f.bind("paradev");
    expect(statSync(a.file).mode&0o777).toBe(0o600);
    await expect(enroll(a.admin,a.file,f.url,"hermes","hermes","personal")).rejects.toThrow();
    expect(await enroll(a.admin,a.file,f.url,"hermes","hermes","personal",true)).toEqual(a.binding);
    expect((await b.client.doctor()).connected).toBe(true);
    const e={session:"one",source:"m",occurred_at:at,producer:"owner_input" as const,visibility:"shared" as const,text:first};
    expect(a.client.capture(e)).toBe("captured");
    expect(await a.client.box.flush()).toBe(1);
    expect((await a.client.doctor()).last_job?.status).toBe("queued");
    expect((await b.client.recall({session:"two",query:question,turn:"1"})).count).toBe(0);
    await f.drain();
    expect((await a.client.doctor()).last_job).toMatchObject({status:"succeeded",learned:1});
    const packet=await b.client.recall({session:"two",query:question,turn:"2"});
    const messages:string[]=[];
    expect(await b.client.emit("two",packet,s=>messages.push(s))).toBe(true);
    expect(messages[0]).toContain("bergamot");
    expect(messages[0]).toContain('"speaker":"alex"');
    expect(messages[0]).toContain('"client":"hermes"');
    expect(messages[0]).toContain(at);
    expect(messages[0]).toContain('"confidence":0.96');
    expect(memoryTokens(messages[0])).toBe(packet.tokens_used);
    expect(packet.tokens_used).toBeLessThanOrEqual(700);
    expect((await b.client.recall({session:"two",query:question,turn:"2"})).state).toBe("duplicate");
    expect((await b.client.recall({session:"two",query:other,turn:"3"})).state).toBe("abstained");
    b.client.capture({...e,text:second});await b.client.box.flush();await f.drain();
    expect((await a.client.recall({session:"one",query:willow,turn:"4"})).context).toContain("juniper");
    const stranger=await f.bind("hermes","hermes","personal",f.other);
    const isolated=await f.bind("portable","private","private");
    for(const x of [stranger,isolated])expect((await x.client.recall({session:"one",query:question,turn:"a"})).count).toBe(0);
    const portable=await f.bind("portable");
    const r=await portable.run([process.execPath,join(script,"../../../examples/portable.ts"),portable.file,portable.state],
      {session:"turn",id:"1",text:question,at});
    expect(r.err).toBe("");
    expect(JSON.parse(r.out)).toEqual({capture:"captured",context_injected:true,delivered:1});
    const cli=[process.execPath,join(script,"connect.ts"),"stdio",portable.file,portable.state,"portable"];
    const run=(o:any)=>portable.run(cli,o).then(r=>JSON.parse(r.out));
    expect(await run({protocol:"future",action:"recall"})).toMatchObject({error:"unsupported_protocol"});
    expect(await run({protocol:PROTOCOL,action:"capture",events:[{...e,role:"user"}]})).toMatchObject({captured:["quarantined"]});
    expect((await run({protocol:PROTOCOL,action:"recall",session:"one",turn:"a",query:question})).context).toContain("bergamot");
  }finally{f.close()}
});
