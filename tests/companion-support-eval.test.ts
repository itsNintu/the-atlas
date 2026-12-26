import {expect,test} from "bun:test";
import type {AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {memoryTokens} from "../src/memory.ts";
import {scoreSupportRead,supportHostCases} from "../scripts/companion-support-eval.ts";
import {requests} from "../scripts/fixtures/companion-support-eval.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const claim={predicate:"support_preference"};

test("host review pairs each approved request with a fresh instruction and keeps grading and source text separate",async()=>{
  const rows=await supportHostCases();
  expect(rows).toHaveLength(24);
  for (const request of requests) {
    const active=rows.find(row=>row.scene==="standing/"+request.style)!;
    const immediate=rows.find(row=>row.scene==="override/"+request.style)!;
    expect(active.query).toBe(request.query);
    expect(active.agent_context).toContain("Standing preference | "+(request.cue??request.guide));
    expect(active.turn_instructions).toBe(request.guide);
    expect(immediate.query).toBe(request.override);
    expect(immediate.agent_context).not.toContain("Standing preference |");
    expect(immediate.expected).not.toBe(active.expected);
    for (const row of [active,immediate]) {
      const input=[row.query,row.agent_context,row.turn_instructions].join(" ");
      expect(row.expected).toBeTruthy();
      for (const excluded of [request.source,request.withdrawal,row.expected]) expect(input).not.toContain(excluded);
    }
  }
},30_000);

test("support scoring needs the exact receipt, packed cue and actual host instruction",async()=>{
  const f=companionFixture();
  try {
    const rule=requests.find(item=>item.style==="ask_joke")!;
    const {e,id}=f.seed("earlier",at(1),rule.source,claim);
    const p=await f.recall(rule.query,at(10),owner) as AtlasPacket;
    const source={memory_id:id,event_id:e.event_id,client_id:e.client_id,role:e.role,revision:e.revision,occurred_at:e.occurred_at};
    const score=(packet:AtlasPacket)=>scoreSupportRead(packet,"applicable",rule,source);
    expect(score(p)).toMatchObject({cited:true,fitted:true,instructed:true,exact:true});
    expect(scoreSupportRead(p,"withdrawn",rule,source)).toMatchObject({unexpected:true,exact:false});
    for (const change of [{memory_id:"other"},{event_id:"later"},{client_id:"elsewhere"},
      {role:"assistant" as const},{revision:2},{occurred_at:at(2)}])
      expect(scoreSupportRead(p,"applicable",rule,{...source,...change})).toMatchObject({cited:false,exact:false});
    const wrong=structuredClone(p);
    wrong.companion!.response.preference!.style="listen";
    expect(score(wrong)).toMatchObject({cited:true,fitted:true,instructed:false,exact:false});
    const missing=structuredClone(p);
    missing.companion!.response.posture="task";
    expect(score(missing)).toMatchObject({received:"ask_joke",cited:true,fitted:true,instructed:false,exact:false});
    // Keep the structured tone and token count consistent with the
    // transmitted text. Extra guidance must still fail the check.
    const stale=structuredClone(p);
    stale.companion!.response.tone+=" Standing preference | Ask them what they regret.";
    stale.agent_context="Companion simulation | "+stale.companion!.response.tone;
    stale.tokens_used=memoryTokens(stale.agent_context);
    expect(score(stale)).toMatchObject({fitted:false,exact:false});
    delete stale.companion!.response.preference;
    expect(scoreSupportRead(stale,"deleted",rule)).toMatchObject({unexpected:true,exact:false});
  } finally {f.store.close();}
});

test("listening on the current turn supplies no evidence of a saved request",async()=>{
  const f=companionFixture();
  try {
    const rule=requests.find(item=>item.style==="listen")!;
    const p=await f.recall(rule.override,at(10),owner) as AtlasPacket;
    expect(scoreSupportRead(p,"listen_now",rule)).toMatchObject({
      received:null,current:true,instructed:true,cited:false,unexpected:false,exact:true,
    });
    expect(scoreSupportRead(p,"restored",rule)).toMatchObject({current:true,exact:false});
    const quiet=await f.recall("How does a compass work?",at(10),owner) as AtlasPacket;
    expect(scoreSupportRead(quiet,"listen_now",rule)).toMatchObject({current:false,exact:false});
    expect(()=>scoreSupportRead(quiet,"guest",rule)).toThrow();
    expect(()=>scoreSupportRead(quiet,"shared",rule)).toThrow();
  } finally {f.store.close();}
});

test("a task override needs its own complete cue, the right instruction and a withheld read",async()=>{
  const f=companionFixture();
  try {
    const rules=requests.filter(r=>r.task);
    expect(rules).toHaveLength(6);
    const read=async(query:string)=>await f.recall(query,at(10),owner) as AtlasPacket;
    const quiet=await read("How does a compass work?");
    const other=await read("I am stuck on a riddle. Give me a hint.");
    for(const rule of rules) {
      const score=(p:AtlasPacket)=>scoreSupportRead(p,"turn_override",rule);
      const p=await read(rule.override);
      expect(score(p)).toMatchObject({expectedTask:rule.task,task:rule.task,taskFits:true,exact:true});
      expect(score(quiet)).toMatchObject({unexpected:false,taskFits:false,exact:false});
      expect(score(other)).toMatchObject({task:"hint",unexpected:true,taskFits:false,exact:false});
      expect(scoreSupportRead(p,"nearby",rule)).toMatchObject({unexpected:true,exact:false});
      const extra=structuredClone(p);
      extra.companion!.response.tone+=" One more thing.";
      extra.agent_context="Companion simulation | "+extra.companion!.response.tone;
      extra.tokens_used=memoryTokens(extra.agent_context);
      expect(score(extra)).toMatchObject({taskFits:false,exact:false});
      for (const inconsistent of [{history_withheld:undefined},{reader_status:"scored" as const},{embedding_cache:"hit"}])
        expect(score({...p,retrieval:{...p.retrieval,...inconsistent}})).toMatchObject({taskFits:false,exact:false});
      expect(()=>score({...p,tokens_used:p.tokens_used-1})).toThrow();
    }
  } finally {f.store.close();}
});

test("an override for advice, celebration or an unprompted task rejects an unrelated response",async()=>{
  const f=companionFixture();
  try {
    const read=async(q:string)=>await f.recall(q,at(10),owner) as AtlasPacket;
    const quiet=await read("How does a compass work?");
    const listen=await read("Please just listen.");
    const other=await read("I am stuck on a riddle. Give me a hint.");
    const rules=requests.filter(r=>!r.listenNow && !r.task);
    expect(rules).toHaveLength(4);
    for(const rule of rules) {
      const score=(p:AtlasPacket)=>scoreSupportRead(p,"turn_override",rule);
      const packet=await read(rule.override);
      const silent=rule.style==="plain" || rule.style==="ask_joke";
      expect(score(packet).exact,rule.style).toBeTrue();
      expect(score(quiet).exact,rule.style).toBe(silent);
      for(const wrong of [listen,other]) expect(score(wrong).exact,rule.style).toBeFalse();
      const changed=structuredClone(packet);
      const response=changed.companion!.response;
      response.included=true;
      response.tone="Offer an unrelated suggestion.";
      changed.agent_context="Companion simulation | "+response.tone;
      changed.tokens_used=memoryTokens(changed.agent_context);
      expect(score(changed).exact,rule.style).toBeFalse();
    }
  } finally {f.store.close();}
});
