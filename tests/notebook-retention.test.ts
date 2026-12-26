import { afterEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { App } from "../src/app.ts";
import { BrowserAuth } from "../src/browser-auth.ts";
import { DERIVED_RESET_CONFIRMATION, resetDerivedBrain } from "../src/derived-reset.ts";
import { ApiError } from "../src/errors.ts";
import { MemoryWorker } from "../src/memory.ts";
import { Store } from "../src/store.ts";

const origin = "https://atlas.creator.gg";
const aged = "2010-01-01T00:00:00.000Z";
const stores: Store[] = [];
afterEach(() => { for (const s of stores.splice(0)) s.close(); });

// Only the identity broker and language decisions are synthetic. Use the real
// notebook, job state transitions, expiry pass, evidence reads and withdrawal.
async function fixture() {
  const s = new Store(":memory:");
  stores.push(s);
  const app = new App(s);
  app.browserAuth = new BrowserAuth(s, async () => Response.json({
    identity: { issuer:"https://platform.creator.gg", company_id:"fixture", workspace_id:"fixture",
      user_id:"owner", location_id:"fictional", workspace_name:"Synthetic studio" },
    grant_token:"cat_"+"g".repeat(43), expires_at:Date.now()+86_400_000,
  }));
  const login = await app.fetch(new Request(origin+"/auth/login?target=connect"));
  const callback = await app.fetch(new Request(origin+"/auth/callback",{
    method:"POST", headers:{Origin:"https://agents.creator.gg",Cookie:login.headers.getSetCookie()[0].split(";")[0]},
    body:new URLSearchParams({ ticket:"caticket_"+"t".repeat(43),state:new URL(login.headers.get("location")!).searchParams.get("state")! }),
  }));
  const headers:Record<string,string> = {Origin:origin,Cookie:callback.headers.getSetCookie()[0].split(";")[0],"Content-Type":"application/json"};
  const call = async (path="", data?:unknown, status=200) => {
    const req = new Request(origin+"/auth/connections"+path,{headers,
      ...(data===undefined ? {} : {method:"POST",body:JSON.stringify(data)})});
    const r = await app.fetch(req);
    expect(r.status).toBe(status);
    return r.json() as Promise<any>;
  };
  headers["X-Atlas-View-Context"] = (await call()).view_context;
  await call("/enable",{sharing:"private"});
  const agent = (await call()).notebook.agent;
  const actor = s.one("SELECT p.*,n.credential_id FROM hosted_notebooks n JOIN principals p ON p.id=n.principal_id");
  const row = (key:string) => s.one(`SELECT e.*,j.status AS job FROM memory_events e JOIN memory_jobs j ON j.id=e.job_id
    WHERE e.event_id=? ORDER BY e.revision DESC LIMIT 1`,agent+":"+key);
  const age = (key:string) => s.run("UPDATE memory_events SET accepted_at=? WHERE id=?",aged,row(key).id);
  const save = async (text:string) => {
    const id = randomUUID();
    await call("/save",{id,text,revision:1});
    return id;
  };
  const worker = new MemoryWorker(s,{
    async audit(input) {
      if (input.latest.content === "Thanks for your help.")
        return {choice:"session_context",confidence:1,model:"authored",elapsed_ms:0};
    },
    async curate({event:e}) {
      if (e.content === "I like writing in green ink.") throw new ApiError(503,"fixture_error","Synthetic terminal failure");
      if (e.content === "I like writing in blue ink.") throw new ApiError(503,"fixture_delay","Synthetic delay",true);
      return {decisions:[{kind:"assertion",subject:"Lantern",predicate:"based_in",object:"Porto",scope:"agent:"+agent,
        valid_from:e.occurred_at,valid_to:null,confidence:.9,importance:.8,evidence_event_ids:[e.event_id]}]};
    },
    async embed(){return {model:"disabled",vectors:[]}},
  });
  return {s,memory:app.memory,agent,actor,worker,call,row,age,save};
}

test("notebook retention clears terminal raw messages, preserves evidence, and allows withdrawal",async()=>{
  const {memory,agent,actor,worker,call,row,age,save}=await fixture();
  const keys:string[]=[];
  for(const [text,status] of [["Thanks for your help.","skipped"],["I like writing in green ink.","failed"],
                            ["The Lantern studio is based in Porto.","succeeded"]]) {
    const key=await save(text);
    keys.push(key);
    expect(await worker.runOnce()).toBe(true);
    expect(row(key).job).toBe(status);
    expect(row(key).content).toBe(text);
  }
  expect(memory.retain()).toBe(0);
  keys.forEach(age);
  expect(memory.retain()).toBe(3);
  expect(memory.retain()).toBe(0);
  const entries=(await call()).notebook.entries;
  expect(entries).toHaveLength(3);
  for(const key of keys) {
    expect(row(key)).toMatchObject({content:null,metadata_json:null});
    expect(entries.find((e:any)=>e.id===key)).toMatchObject({text:"",expired:true,revision:1,learned:key===keys[2]?1:0});
  }
  expect(()=>memory.reprocess(actor,agent,row(keys[0]).job_id,1,"test")).toThrow();
  expect(()=>memory.retry(actor,agent,row(keys[1]).job_id)).toThrow();
  expect((await call("/retry",{id:keys[1],revision:1},409)).error.code).toBe("job_not_retryable");
  expect(await worker.runOnce()).toBe(false);
  for(const id of keys)await call("/withdraw",{id,revision:1});
  expect((await call()).notebook.entries).toEqual([]);
  expect(memory.store.one("SELECT count(*) n FROM memories").n).toBe(0);
});

test("notebook expiry keeps queued, leased and retryable work and all pre-reset source text",async()=>{
  const {memory,s,worker,row,age,save}=await fixture();
  const previous=await save("Thanks for your help.");
  expect(await worker.runOnce()).toBe(true);
  expect(row(previous).job).toBe("skipped");
  resetDerivedBrain(s,DERIVED_RESET_CONFIRMATION);
  age(previous);
  const retry=await save("I like writing in blue ink.");
  expect(await worker.runOnce()).toBe(true);
  expect(row(retry).job).toBe("retry");
  const running=await save("The Lantern studio is based in Porto.");
  s.run("UPDATE memory_jobs SET available_at=? WHERE id=?",Date.now()+60_000,row(retry).job_id);
  expect(worker.claim()?.id).toBe(row(running).job_id);
  const queued=await save("The Lantern studio is based in Porto.");
  for(const id of [retry,running,queued])age(id);
  expect(row(running).job).toBe("running");
  expect(row(queued).job).toBe("queued");
  expect(memory.retain()).toBe(0);
  for(const id of [previous,retry,running,queued])expect(row(id).content).toBeTruthy();
});

test("cancelled notebook jobs follow configured retention only after all active work ends",async()=>{
  const {memory,s,row,age,save}=await fixture();
  const key=await save("The Lantern team meets on Tuesday.");
  const e=row(key);
  s.run("UPDATE memory_jobs SET status='cancelled' WHERE id=?",e.job_id);
  s.run("INSERT INTO memory_jobs (id,event_pk,status,available_at,created_at,reset_epoch) VALUES (?,?,'retry',?,?,?)",
    "extra",e.id,Date.now(),e.accepted_at,e.reset_epoch);
  age(key);
  expect(memory.retain()).toBe(0);
  expect(row(key).content).toBe(e.content);
  s.run("UPDATE memory_jobs SET status='cancelled' WHERE id='extra'");
  const previous=process.env.THE_ATLAS_RAW_RETENTION_DAYS;
  try {
    process.env.THE_ATLAS_RAW_RETENTION_DAYS="0";
    expect(memory.retain()).toBe(0);
    s.run("UPDATE memory_events SET accepted_at=? WHERE id=?",new Date(Date.now()-2*86_400_000).toISOString(),e.id);
    process.env.THE_ATLAS_RAW_RETENTION_DAYS="30";
    expect(memory.retain()).toBe(0);
    process.env.THE_ATLAS_RAW_RETENTION_DAYS="1";
    expect(memory.retain()).toBe(1);
    expect(row(key)).toMatchObject({content:null,metadata_json:null,job:"cancelled"});
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_RAW_RETENTION_DAYS;
    else process.env.THE_ATLAS_RAW_RETENTION_DAYS=previous;
  }
});
