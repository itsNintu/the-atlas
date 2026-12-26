import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {DERIVED_RESET_CONFIRMATION,resetDerivedBrain} from "../src/derived-reset.ts";

const initial="Please be honest whenever I share my illustrations with you.";
const request="What do you think of my illustrations?";
const cancel="I withdraw my request about feedback on my illustrations.";
const options={unverified_speaker:false,companion_details:true};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",
  object:"that support request",scope:"business:alex"};
const privateSupport={predicate:"support_preference",scope:"agent:wren"};

for (const scope of ["agent:wren","user:alex","business:alex"])
  for (const complete of [true,false]) for (const retained of [false,true]) {
    test(scope+" withdrawal "+(complete?"exact":"paraphrased")+(retained?" after retention":""),async()=>{
      const f=companionFixture();
      try {
        const q="Today’s a rough day. Can we start as usual? Does this make sense to you?";
        const style=async()=>(await f.state(q,at(8),{unverified_speaker:false,companion_details:true})).response.preference?.style;
        f.seed("earlier",at(2),"On a tough day I prefer quiet company before advice.",
          {kind:"assertion",subject:"Alex",predicate:"prefers_support",object:"quiet company before advice on difficult days"});
        expect(await style()).toBe("listen");
        const content="I withdraw my request for support on rough days.";
        const claim=f.seed("undo",at(6),content,{kind:"assertion",subject:"Alex",predicate:"takes_back",
          object:complete?content:"that support request",scope});
        f.worker.validate([claim.decision],claim.e,f.memory.authorize(f.actor,"wren","write"),[]);
        if (retained) {
          f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
          f.memory.retain();
          expect(f.store.one("SELECT content FROM memory_events WHERE event_id='undo'").content).toBeNull();
        }
        expect(await style()).toBeUndefined();
        f.remove("undo");
        expect(await style()).toBe("listen");
      } finally { f.store.close(); }
    });
  }

test("a paraphrased withdrawal applies only to the right subject, clocks and authorized audience",async()=>{
  const f=companionFixture();
  try {
    const style=async(day:number,extra={})=>(await f.state(request,at(day),{...options,...extra})).response.preference?.style;
    f.seed("illustrations",at(2),initial,privateSupport);
    f.seed("rough",at(3),"On a tough day I prefer quiet company before advice.",privateSupport);
    const prior=(await f.recall(request,at(6),options)).recorded_at;
    await Bun.sleep(2);
    const {id,e}=f.seed("withdrawn",at(4),cancel,shared,{thread_id:"kitchen"});
    expect(f.store.one("SELECT excerpt FROM memory_supports WHERE memory_id=?",id).excerpt).toBeNull();
    const key=f.store.one("SELECT withdrawal_key FROM memory_preference_sources WHERE event_pk=?",e.id).withdrawal_key;
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(await style(3)).toBe("candid");
    expect(await style(6,{recorded_at:prior})).toBe("candid");
    expect(await style(6,{conversation_scope:"thread"})).toBe("candid");
    expect(await style(6)).toBeUndefined();
    expect(JSON.stringify(await f.recall(request,at(6),options))).not.toContain(key);
    const opening="Today’s a rough day. Can we start as usual?";
    expect((await f.state(opening,at(6),options)).response.preference?.style).toBe("listen");
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='business:alex' AND action='read'",f.actor.id);
    expect(await style(6)).toBe("candid");
    f.remove("withdrawn");
    expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(0);
  } finally {f.store.close();}
});

test("a shared request cannot set a positive style or reappear as an instruction through a shared paraphrase",async()=>{
  const f=companionFixture();
  try {
    const {id}=f.seed("shared",at(1),initial,{...shared,predicate:"prefers",object:"candid feedback on illustrations"});
    for (const dense of [false,true]) {
      if (dense) for(let n=0;n<16;n++) f.seed("example"+n,at(2),"I keep spare illustrations in volume "+n+".",
        {...shared,predicate:"keeps",object:"illustrations in volume "+n});
      for(const query of [request,"What do I prefer for my illustrations?"]) {
        const p=await f.recall(query,at(7),options);
        expect(p.companion?.response.preference).toBeUndefined();
        expect(p.memories.some(m=>m.id===id)).toBe(false);
        expect(p.agent_context).not.toContain("candid feedback");
      }
    }
    f.seed("cancel",at(5),cancel,shared);
    expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(2);
    const reset=resetDerivedBrain(f.store,DERIVED_RESET_CONFIRMATION);
    expect(reset.after.memory_preference_sources).toBe(0);
  } finally {f.store.close();}
});

test("a clipped or unapproved withdrawal cannot become a complete request on expiry",async()=>{
  for (const [source,metadata] of [
    [cancel+" This is just an example.",{}],
    [cancel,{companion_curation:false}],
    [cancel,{metadata:{part_index:0,part_count:2}}],
    [cancel,{metadata:{atlas_partial_statement:1}}],
    ["I like summer.",{metadata:{withdrawal_key:"forged",preference_source:true}}],
  ] as const) {
    const f=companionFixture();
    try {
      f.seed("prior",at(1),initial,privateSupport);
      f.seed("test",at(5),source,{...shared,object:cancel},metadata);
      for (let n=0;n<2;n++) {
        expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(0);
        expect((await f.state(request,at(8),options)).response.preference?.style).toBe("candid");
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
      }
    } finally {f.store.close();}
  }
});
