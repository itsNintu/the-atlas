import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { App } from "../src/app.ts";
import { Store } from "../src/store.ts";
import { at, companionFixture } from "./companion-fixture.ts";

// A second WAL connection can commit during synchronous JSON serialization.
// Commit once inside the outer encoder after producing the bytes, replacing
// timing assumptions with the last deterministic point before it returns.
for (const wire of ["REST","MCP"]) for (const tool of ["recall","graph"]) {
  test(wire+" "+tool+" discards already serialized bytes on a WAL grant change",async()=>{
    const dir=mkdtempSync(join(tmpdir(),"atlas-serialization-"));
    const f=companionFixture(join(dir,"test.sqlite"));
    const writer=new Store(f.store.path);
    const old=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    try {
      process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
      f.seed("key",at(1),"The brass key is in the walnut cabinet.",
        {kind:"assertion",subject:"Brass key",predicate:"stored_in",object:"walnut cabinet"});
      const app=new App(f.store);
      app.memory=f.memory;
      const mcp=wire==="MCP";
      const args=tool==="recall" ? {query:"Where is the brass key?",thread_id:"home",embedding_wait_ms:0} : {};
      const path=mcp?"/mcp":tool==="recall"?"/v1/recall":"/v1/memory/graph";
      const read=()=>app.fetch(new Request("https://example.invalid"+path,{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+f.owner.token,
          "X-Atlas-Result":"host-v1","X-Atlas-Companion":"true","X-Atlas-Companion-Details":"true"},
        body:JSON.stringify(mcp ? {jsonrpc:"2.0",id:1,method:"tools/call",params:{name:tool,arguments:args}} :
          {agent_id:"wren",...args,...(tool==="recall"?{companion:true,companion_details:true,unverified_speaker:false}:{})}),
      }));
      expect(await (await read()).text()).toContain("walnut cabinet");
      const encode=mcp?app.mcp["reply"].bind(app.mcp):app.json.bind(app);
      let encoded=false;
      const interrupt=(value:unknown,status=200,headers?:Record<string,string>)=>{
        const out=encode(value,status,headers);
        if (!encoded) {
          encoded=JSON.stringify(value).includes("walnut cabinet");
          writer.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
        }
        return out;
      };
      if (mcp) app.mcp["reply"]=interrupt;
      else app.json=interrupt;
      const response=await read(),body=await response.json() as any;
      expect(encoded).toBe(true);
      expect(response.status).toBe(mcp?200:409);
      expect(JSON.stringify(body)).not.toContain("walnut cabinet");
      if (mcp) {
        expect(body.result.isError).toBe(true);
        expect(body.result.structuredContent).toBeUndefined();
        expect(body.result.content[0].text).toContain("memory_source_changed");
      } else {
        expect(body.error).toMatchObject({code:"memory_source_changed",retryable:true});
        expect(body.data).toBeUndefined();
      }
    } finally {
      if (old===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
      else process.env.THE_ATLAS_MCP_OWNER_AGENTS=old;
      writer.close(); f.store.close(); rmSync(dir,{recursive:true,force:true});
    }
  });
}
