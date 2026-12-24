import { expect,test } from "bun:test";
import { companionFixture, at, assistant } from "./companion-fixture.ts";
import { validateDecisions, type Decision } from "../src/inference.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { now } from "../src/store.ts";

// Synthetic, explicitly authored assertions and excerpt boundaries. Nothing
// is sent to an extractor. The event, job, support and reads are real.
const request="When I'm furious with Fabian, please let me get it out and wait for me to ask before you suggest a fix.";
const practice="I rehearse brass scales in the amber attic with my band.";
const story="I folded my first festival ticket into a tiny kite and hung it inside the kitchen window.";
const owner={unverified_speaker:false,companion_details:true};
type Fixture=ReturnType<typeof companionFixture>;
type Part="complete"|"first"|"last"|"chunk";

function add(f:Fixture, part:Part, id:string, text:string, claim:Partial<Decision>) {
  const body=part==="chunk" ? "Another sentence. ".repeat(340)+text : text;
  const split=part==="first"||part==="last";
  const receipt=f.event(id,body,at(2),{metadata:{message_id:"synthetic-tail",part_count:split?2:1,part_index:part==="last"?1:0}});
  const j=f.worker.claim();
  expect(j?.id).toBe(receipt.job_id);
  const {e,scopes}=f.worker.live(j)!;
  const [d]=validateDecisions({decisions:[{
    kind:"assertion",scope:"agent:wren",object_entity:false,valid_from:at(2),valid_to:null,
    importance:0.7,confidence:0.9,evidence_event_ids:[id],...claim,
  }]}).decisions;
  f.worker.validate([d],e,scopes,[]);
  expect(companionEpisodeAllowed(d,e)).toBe(true);
  return f.store.transaction(()=>{
    // Ordinary assertions can be based on a single worker fragment.
    const memory=f.worker.apply({...e,content:text},d,undefined,"disabled",f.memory.authorize(f.actor,"wren"));
    f.store.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?",now(),e.id);
    f.worker.finish(j,"succeeded");
    return memory;
  });
}

function expire(f:Fixture) {
  f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
  f.memory.retain();
  f.memory.retain();
  expect(f.store.one("SELECT COUNT(*) AS n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
}

for (const part of ["complete","first","last","chunk"] as const) {
  test("ordinary witness eligibility survives raw expiry for "+part+" text",async()=>{
    const f=companionFixture();
    try {
      add(f,part,"listen",request,{subject:"Alex",predicate:"prefers_when_angry",object:"listen first"});
      const bands=add(f,part,"scales",practice,{subject:"Band",predicate:"practices_in",object:"amber attic"});
      const stamp=now();
      const check=async(recorded_at?:string)=>{
        const settings={...owner,recorded_at};
        const reply=await f.recall("I'm furious with Fabian again.",at(3),settings);
        const fact=await f.recall("Where do I rehearse brass scales?",at(3),settings);
        const eligible=part==="complete";
        expect(reply.companion?.response.preference?.style).toBe(eligible?"listen":undefined);
        expect(fact.memories.map(m=>m.id)).toEqual(eligible?[bands]:[]);
        expect(JSON.stringify([reply,fact])).not.toMatch(/atlas_partial_statement|synthetic-tail/);
      };
      await check();
      expire(f);
      await check(stamp);
      await check();
      for(const row of f.store.all("SELECT metadata_json FROM memory_events"))
        expect(row.metadata_json).toBe(part==="complete"?null:'{"atlas_partial_statement":1}');
      f.remove("listen"); f.remove("scales");
      expect((await f.state("I'm furious with Fabian again.",at(3),owner)).response.preference).toBeUndefined();
      expect((await f.recall("Where do I rehearse brass scales?",at(3),owner)).memories).toEqual([]);
    } finally {f.store.close();}
  });
}

test("expiration preserves approved private passages and the original assistant audience",async()=>{
  const f=companionFixture();
  try {
    const old={metadata:{message_id:"synthetic-tail",conversation_audience:"agent"},...assistant};
    f.seed("view",at(2),"I prefer easy walks because there is time to look around.",
      {subject:"easy walks",predicate:"agent_favors",object:"there is time to look around"},old);
    f.seed("moment",at(3),story+" Another sentence.".repeat(150),
      {subject:"Speaker",predicate:"personal_moment",object:story});
    f.seed("joy",at(4),"I am relieved.");
    const before=await f.state("What do you think of easy walks?",at(5),owner);
    expect(before.opinions.map(o=>o.view)).toEqual(["favor"]);
    expect(before.grounding.independent_experiences).toBe(1);
    expire(f);
    expect(await f.state("What do you think of easy walks?",at(5),owner)).toEqual(before);
    expect(f.store.one("SELECT metadata_json FROM memory_events WHERE event_id='view'").metadata_json)
      .toBe('{"conversation_audience":"agent"}');
    const r=await f.recall("What do you remember about my first festival ticket?",at(5),owner);
    expect(r.agent_context).toContain("tiny kite");
    expect(r.agent_context).not.toContain("Another sentence");
  }finally{f.store.close();}
});

test("expiry cannot authorize a whole account from a clipped passage or client metadata",async()=>{
  for(const [predicate,passage,ask] of [
    ["personal_moment","I falsely told the board you supported my plan.","Have I made things right between us?"],
    ["shared_experience","I was glad we could disagree about my plan.","How have I changed since our fight?"],
    ["shared_experience","I was hurt when you made fun of my poetry.","Did any of your jokes hurt me?"],
  ]) for(const complete of [true,false]) {
    const f=companionFixture();
    try {
      // This long initial sentence causes the verbatim witness at the
      // end of the event to be exactly the same size as the episode.
      const body=complete ? passage : "I worked on the "+"tile ".repeat(440)+"pattern. "+passage;
      const {decision,e}=f.seed("clip",at(2),body,{predicate,object:passage},
        {metadata:{atlas_complete_episode:complete?0:1,transient:"synthetic-tail"}});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(f.store.one("SELECT excerpt FROM memory_supports WHERE event_pk=?",e.id).excerpt).toBe(passage);
      const check=async()=>{
        const p=await f.recall(ask,at(7),owner);
        const c=p.companion;
        const source=c?.recollections?.[0]?.source??c?.reflection?.observations?.[0]?.source;
        expect(source?.event_id).toBe(complete ? "clip" : undefined);
        expect(JSON.stringify(p)).not.toMatch(/synthetic-tail|atlas_complete_episode|tile tile/);
        return p.agent_context;
      };
      const first=await check();
      expire(f);
      expect(await check()).toBe(first);
      expect(f.store.one("SELECT metadata_json FROM memory_events WHERE id=?",e.id).metadata_json)
        .toBe(complete ? '{"atlas_complete_episode":1}' : '{"atlas_complete_episode":0}');
      f.remove("clip");
      expect((await f.state(ask,at(7),owner)).reflection?.observations??[]).toEqual([]);
      expect(f.store.one("SELECT metadata_json FROM memory_events WHERE id=?",e.id).metadata_json).toBeNull();
    } finally {f.store.close();}
  }
});
