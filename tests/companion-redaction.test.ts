import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { atlasCompanion } from "../plugins/atlas-companion/client.ts";
import { Outbox, recall, canonical, type Message } from "../plugins/atlas-memory/scripts/legacy-companion.ts";
import { redact } from "../src/inference.ts";
import { captureParts, maskedPreview } from "../plugins/atlas-memory/scripts/redaction.ts";
import { companionEpisodeAllowed, multipartEpisode } from "../src/companion-contract.ts";
import { hash } from "../src/store.ts";
import { fixture } from "./helpers.ts";

const token = "synthetic-redaction-fixture";
const cred = {url:"http://127.0.0.1",agent_id:"wren",token};
const when = "2026-02-01T00:00:00.000Z";
const marker = "[REDACTED_CREDENTIAL]";
const sample = "example_only_illustration";
const assignment = "password=" + sample;
const content = (at:number, tag=assignment) => "We discussed this form. ".padEnd(at, "x") + " " + tag + " A second thought.";
const message = (key:string,content:string): Message => ({key,role:"user",content,occurred_at:when});

async function local() {
  const f=await fixture();
  const agent = await f.call("POST","/v1/memory/agents",{agent_id:"wren",name:"Wren",token_hash:hash(token)});
  expect(agent.status).toBe(200);
  const client=atlasCompanion({endpoint:cred.url+"/mcp",token,unverified_speaker:true,
    companion:true,companion_curation:true,fetch:r=>f.app.fetch(r)});
  await client.verifyAgent("wren");
  return {f,client};
}

test("MCP capture masks across part boundaries before durable intake and keeps approved edits idempotent", async()=>{
  const {f,client}=await local();
  const thread_id="submitted";
  try {
    const save=(content:string)=>client.remember({thread_id,
      messages:[{message_id:"entry",role:"user",content,occurred_at:when}]});
    const current=()=>f.store.all(`SELECT e.content,e.status,e.companion_curation,e.metadata_json FROM memory_heads h
      JOIN memory_events e ON e.id=h.event_pk WHERE e.operation='upsert' ORDER BY h.event_id`);
    const sequence=[
      content(89_994),content(89_981),content(89_991),content(89_987),content(89_991,"Bearer "+sample),
      content(89_985,'{"access_token":"'+sample+'"}'),content(89_980,"sk-"+"x".repeat(80)),
      content(89_963,assignment.repeat(4_000)),content(89_994,"🚲 "+assignment),
      "A shorter message. "+assignment, "A much longer one. "+ ("password=a ").repeat(10_000)
    ];
    for (const text of sequence) {
      expect((await save(text)).accepted).toBe(1);
      const heads=current();
      const joined=heads.map(row=>row.content).join("");
      expect(joined===redact(text)).toBe(true);
      expect(joined).toContain(marker);
      expect(joined).not.toContain("illustration");
      for (const [index,row] of heads.entries()) {
        expect(row.content.length).toBeLessThanOrEqual(90_000);
        expect(row.status).toBe("pending");
        expect(row.companion_curation).toBe(1);
        expect(JSON.parse(row.metadata_json)).toMatchObject({part_index:index,part_count:heads.length,message_id:"entry"});
      }
      expect((await save(text)).unchanged).toBe(1);
    }
    expect((await client.forget({thread_id,message_ids:["entry"]})).deleted).toBe(1);
    expect(current()).toEqual([]);
  } finally { f.store.close(); }
});

test("credential masking cannot displace a machine refusal on the original or final part boundary", async()=>{
  const {f,client}=await local();
  const dir=mkdtempSync(join(tmpdir(),"atlas-outbox-"));
  const box=new Outbox(dir);
  try {
    const prior="Keep the original message.";
    const save=(content:string)=>client.remember({thread_id:"s",messages:[{message_id:"m",role:"user",content}]});
    box.enqueue(cred,"s",message("u:m",prior),"alex");
    expect((await save(prior)).accepted).toBe(1);
    const short = assignment + " ";
    for (const width of [90_000,90_000+short.length-redact(short).length]) {
      const text=short.padEnd(width,"a")+"[completion] unsubmitted";
      box.enqueue(cred,"s",message("u:m",text),"alex");
      expect((await save(text)).skipped).toBe(1);
      expect(f.store.all("SELECT content FROM memory_events")).toEqual([{content:prior}]);
      expect(box.pending(cred).map(row=>JSON.parse(row.body).content)).toEqual([prior]);
    }
  } finally { box.close(); rmSync(dir,{recursive:true,force:true}); f.store.close(); }
});

test("recent context can never send an unmasked suffix of a recognized assignment to the query encoder",async()=>{
  const {f,client}=await local();
  const observed:string[]=[];
  f.app.memory.inference.embed=async (texts:string[])=>{
    observed.push(...texts);
    throw new Error("No provider");
  };
  try {
    const query="Which country is it in?";
    const turn={query,embedding_wait_ms:100,thread_id:"s"};
    for (const offset of [580,596,599,600,601,605,610,640]) {
      const text = "We discussed "+assignment+" ".repeat(offset-sample.length-10)+" Riverbend";
      const recent_context=[{role:"user" as const,content:text}];
      for (const companion of [true,false]) {
        await client.beforeTurn({...turn,recent_context,companion});
        await f.call("POST","/v1/recall",{...turn,recent_context,agent_id:"wren",companion},token);
      }
    }
    expect(observed.some(text=>text.includes("Riverbend"))).toBe(true);
    expect(observed.some(text=>text.includes("illustration"))).toBe(false);
  } finally { f.store.close(); }
});

test("the Claude hook masks the outbox and checks the full prompt and previous message before clipping",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-outbox-"));
  const box=new Outbox(dir);
  const requests:unknown[]=[];
  const fetch=globalThis.fetch;
  try {
    const m=message("u:m",content(89_994));
    box.enqueue(cred,"s",m,"alex",true);
    const rows=box.pending(cred);
    expect(rows.map(row=>JSON.parse(row.body).content).join("")===redact(m.content)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain("illustration");
    box.enqueue(cred,"s",m,null,false);
    expect(box.pending(cred)).toEqual(rows);
    globalThis.fetch=Object.assign(async (_url:unknown,init?:RequestInit)=>{
      requests.push(JSON.parse(String(init?.body)));
      throw new Error("Offline");
    }, {preconnect:fetch.preconnect});
    const prompt="What about it?";
    const previous = "Our form marked "+assignment+" ".repeat(595-sample.length-10)+" Riverbend";
    for(const companion of [true,false]) {
      const settings={companion,owner_author_id:"alex"};
      await recall(cred,box,{session_id:"s",prompt},[message("u:m",previous)],settings);
      await recall(cred,box,{session_id:"s",prompt:content(15_995)},[],settings);
      await recall(cred,box,{session_id:"s",prompt:content(15_989,"Bearer "+sample)},[],settings);
      await recall(cred,box,{session_id:"s",prompt:content(120)},[],settings);
      await recall(cred,box,{session_id:"s",prompt},[message("u:m","The Riverbend case.")],settings);
    }
    const sent=JSON.stringify(requests);
    expect(sent).toContain("The Riverbend case.");
    expect(sent).not.toContain("illustration");
    expect(sent).not.toContain("example_");
  } finally { globalThis.fetch=fetch; box.close(); rmSync(dir,{recursive:true,force:true}); }
});

test("a masked multipart statement stays partial in both transports even if it now fits in one event", async () => {
  const { f, client } = await local();
  const dir = mkdtempSync(join(tmpdir(), "atlas-outbox-"));
  const box = new Outbox(dir);
  const claim = { kind:"episode" as const, scope:"agent:wren", predicate:"agent_favors",
    subject:"night trains", object:"they save time", object_entity:false };
  const long = "I favor night trains because they save time. password=" + "e".repeat(95_000);
  const short = redact(long);
  const save = (content: string) => client.remember({thread_id:"s",
    messages:[{message_id:"m", role:"assistant", content, occurred_at:when}]});
  try {
    for (const [i, text] of [long, short, long].entries()) {
      const truncated = text === long;
      expect((await save(text)).accepted).toBe(1);
      expect((await save(text)).unchanged).toBe(1);
      box.enqueue(cred, "s", {...message("a:m",text),role:"assistant"}, "alex", true);
      box.enqueue(cred, "s", {...message("a:m",text),role:"assistant"}, "alex", true);
      const rows = box.pending(cred);
      expect(rows).toHaveLength(1);
      const event = JSON.parse(rows[0].body);
      expect(event.masked_parts).toBeUndefined();
      expect(event.revision).toBe(i+1);
      const mcp = f.store.one(`SELECT e.role,e.author_id,e.agent_id,e.content,e.metadata_json,e.revision FROM memory_heads h
        JOIN memory_events e ON e.id=h.event_pk`);
      for (const row of [mcp, {...event,metadata_json:JSON.stringify(event.metadata)}]) {
        expect(row.revision).toBe(i+1);
        expect(row.content).toBe(short);
        expect(multipartEpisode(row)).toBe(truncated);
        expect(companionEpisodeAllowed(claim,row)).toBe(!truncated);
      }
    }
  } finally { box.close(); rmSync(dir,{recursive:true,force:true}); f.store.close(); }
});

test("older pending credentials stay local across partial delivery, retention, rescans and genuine edits", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-outbox-"));
  const box = new Outbox(dir);
  const ready = () => box.readyForDelivery(cred, Date.now()+5000);
  try {
    // Recreate actual prior bodies and their identity digests. Neither
    // half of the split assignment alone matches the credential grammar.
    const split = "A".repeat(89_990)+" "+assignment;
    const single = "Details of the form. "+assignment;
    const old = [message("u:m",split),message("u:n",single)];
    for (const m of old) box.enqueue(cred,"s",{...m,content:m.content.replace("password","examplex")},"alex");
    for (const row of box.pending(cred)) {
      const body = JSON.parse(row.body);
      const original = old.find(m=>m.key===body.metadata.message_key)!;
      const start = body.metadata.part_index*90_000;
      body.content = original.content.slice(start,start+90_000);
      const { observed_at, revision, ...stable } = body;
      const { content, ...envelope } = body;
      box.db.query("UPDATE identities SET digest=?,envelope=? WHERE id=?")
        .run(hash(canonical(stable)), canonical(envelope), row.id);
      box.db.query("UPDATE outbox SET body=?,created=1 WHERE id=?").run(canonical(body), row.id);
    }
    const prior = box.pending(cred);
    expect(prior).toHaveLength(3);
    expect(ready()).toHaveLength(0);
    for (const m of old) box.enqueue(cred,"s",m,null,true);
    expect(box.pending(cred)).toEqual(prior);
    const first = prior.find(row=>row.id.endsWith(":u:m:part:0"))!;
    box.ack(first.id,1,{});
    expect(ready()).toHaveLength(0);
    box.retain(1);
    for (const m of old) box.enqueue(cred,"s",m,"alex",true);
    expect(box.pending(cred)).toEqual(prior.filter(row=>row.id!==first.id));
    expect(ready()).toHaveLength(0);
    box.enqueue(cred,"s",message("u:m","A".repeat(89_990)+" password= Replaced by a real question."),"alex");
    box.enqueue(cred,"s",message("u:q","Tea on Saturday?"),"alex");
    const safe = ready().map(row=>JSON.parse(row.body));
    expect(safe.map(body=>body.content)).toEqual([" [REDACTED_CREDENTIAL] by a real question.", "Tea on Saturday?"]);
    expect(safe[0].revision).toBe(2);
    expect(safe[0].metadata.part_index).toBe(1);
    expect(safe[0].companion_curation).toBeUndefined();
    expect(box.pending(cred)).toHaveLength(3);
  } finally { box.close(); rmSync(dir,{recursive:true,force:true}); }
});

test("every masking syntax survives adjacent capture and prompt boundaries", () => {
  for (const label of [
    "password=", "API_KEY: ", "api-key=", "refreshToken=", "'access_token' : '", "Bearer ",
    "sk-", "sk-proj-", "ta_",
  ]) {
    const value = "synthetic_only_illustration_for_this_regression";
    const tag = label + value;
    const safe = redact(tag);
    expect(safe).toContain(marker);
    for (let cut=0; cut<=tag.length; cut++) {
      const bounded = "Read this. ".padEnd(90_000-cut-1, "a")+" "+tag+" in the example.";
      const {pieces} = captureParts(bounded,()=>false);
      expect(pieces.join("") === redact(bounded)).toBe(true);
      expect(pieces.every(p=>p.length<=90_000 && p===redact(p))).toBe(true);
      for (const end of ["head","tail"] as const) {
        const text = "Form "+tag+" included.";
        const limit = end==="head" ? 5+cut : text.length-5-cut;
        const preview = maskedPreview(text,limit,end);
        if (preview!==undefined) {
          expect(preview.length).toBeLessThanOrEqual(limit);
          expect(end==="head" ? redact(text).startsWith(preview) : redact(text).endsWith(preview)).toBe(true);
        }
      }
    }
  }
});

test("masking cannot promote a long prior message to a complete 600-character account", async () => {
  const { f, client } = await local();
  try {
    const prior = "password="+ "s".repeat(130) + " ".repeat(452) + " Riverbend";
    expect(prior.length).toBe(601);
    expect(redact(prior).length).toBeLessThan(600);
    const ask = (content: string) => client.beforeTurn({
      query:"Which country is it in?",thread_id:"s",embedding_wait_ms:0,
      recent_context:[{role:"user",content}],
    });
    expect((await ask(prior)).retrieval.history_withheld).toBe(true);
    expect((await ask(prior.slice(0,-1))).retrieval.history_withheld).toBeUndefined();
  } finally { f.store.close(); }
});
