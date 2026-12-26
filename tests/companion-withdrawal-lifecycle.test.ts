import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";

const request="Please be honest whenever I share my illustrations with you.";
const question="What do you think of my illustrations?";
const cancel="I withdraw my request about feedback on my illustrations.";
const options={unverified_speaker:false,companion_details:true};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",
  object:"that support request",scope:"business:alex"};
const direct={predicate:"support_preference",scope:"agent:wren"};
type Fixture=ReturnType<typeof companionFixture>;
const style=async(f:Fixture,extra={})=>
  (await f.state(question,at(8),{...options,...extra})).response.preference?.style;

for (const [name,claim] of [["private",direct],["shared",shared]] as const) {
  test("a completed "+name+" withdrawal still applies during selective reprocessing",async()=>{
    const f=companionFixture();
    try {
      f.seed("prior",at(1),request,direct);
      const item=f.seed("cancel",at(2),cancel,claim);
      expect(await style(f)).toBeUndefined();
      const job=f.memory.reprocess(f.actor,"wren",item.receipt.job_id!,1,"review");
      expect(await style(f)).toBeUndefined();
      f.store.run("UPDATE memory_jobs SET status='failed' WHERE id=?",job.job_id);
      expect(await style(f)).toBeUndefined();
      if (name==="shared") {
        f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='business:alex' AND action='read'",f.actor.id);
        expect(await style(f)).toBe("candid");
      }
      f.remove("cancel");
      expect(await style(f)).toBe("candid");
      expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(0);
    } finally {f.store.close();}
  });
}

test("a first incomplete job cannot veto a request in a normal or thread read",async()=>{
  const f=companionFixture();
  try {
    f.seed("prior",at(1),request,direct);
    const item=f.seed("cancel",at(2),cancel,shared);
    // Model a worker with staged support and no prior successful job.
    f.store.run("UPDATE memory_jobs SET status='running' WHERE id=?",item.receipt.job_id!);
    f.store.run("UPDATE memory_events SET status='pending',processed_at=NULL WHERE id=?",item.e.id);
    expect(await style(f)).toBe("candid");
    expect(await style(f,{conversation_scope:"thread"})).toBe("candid");
  } finally {f.store.close();}
});

test("single-part transport strings preserve a shared withdrawal after retention",async()=>{
  const f=companionFixture();
  try {
    f.seed("prior",at(1),request,direct);
    const item=f.seed("cancel",at(2),cancel,shared,{metadata:{part_index:"0",part_count:"1"}});
    expect(await style(f)).toBeUndefined();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    f.memory.retain();
    expect(await style(f)).toBeUndefined();
    expect(f.store.one("SELECT content,metadata_json FROM memory_events WHERE id=?",item.e.id))
      .toEqual({content:null,metadata_json:null});
    f.seed("cancel",at(3),"I like watercolors.",{...shared,predicate:"likes",object:"watercolors"},{revision:2});
    expect(await style(f)).toBe("candid");
    expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(0);
  } finally {f.store.close();}
});

test("an explicit partial flag blocks private requests and shared withdrawals",async()=>{
  const f=companionFixture();
  try {
    f.seed("partial",at(1),request,direct,{metadata:{atlas_partial_statement:true}});
    expect(await style(f)).toBeUndefined();
    f.seed("prior",at(2),request,direct);
    for (const [i,metadata] of [{atlas_partial_statement:"1"},{part_count:"2"},{part_index:-1},{part_index:"unknown"}].entries())
      f.seed("cancel"+i,at(3),cancel,shared,{metadata});
    expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(0);
    expect(await style(f)).toBe("candid");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await style(f)).toBe("candid");
  } finally {f.store.close();}
});

test("later support for a shared fact cannot revive an unrelated demoted private veto",async()=>{
  const f=companionFixture();
  try {
    f.seed("prior",at(1),request,direct);
    f.seed("tough",at(1),"On a tough day I prefer quiet company before advice.",direct);
    const opening=async()=> (await f.state("Today’s a rough day. Can we start as usual?",at(8),options))
      .response.preference?.style;
    const first=f.seed("first",at(3),cancel,shared);
    expect(await style(f)).toBeUndefined();
    const prior=(await f.recall(question,at(8),options)).recorded_at;
    await Bun.sleep(2);
    f.memory.reviewAdmission(f.actor,"wren",first.receipt.job_id!,first.id,1,"session_local_owner_correction");
    expect(await style(f)).toBe("candid");
    expect(await opening()).toBe("listen");
    await Bun.sleep(2);
    // Two distinct messages, one generic published assertion.
    const later=f.seed("later",at(5),"I withdraw my request for support on rough days.",{...shared,valid_from:at(3)});
    expect(later.id).toBe(first.id);
    expect(await opening()).toBeUndefined();
    expect(await style(f)).toBe("candid");
    expect(await style(f,{recorded_at:prior})).toBeUndefined();
    f.remove("later");
    expect(await opening()).toBe("listen");
    expect(await style(f)).toBe("candid");
  } finally {f.store.close();}
});

test("a shared paraphrase cannot shadow the same event’s private withdrawal",async()=>{
  const f=companionFixture();
  try {
    f.seed("prior",at(1),request,direct);
    const item=f.seed("cancel",at(2),cancel,direct);
    const publication={...item.decision,...shared};
    f.worker.validate([item.decision,publication],item.e,f.memory.authorize(f.actor,"wren","write"),[]);
    f.worker.apply(item.e,publication,undefined,"disabled",f.memory.authorize(f.actor,"wren"));
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='business:alex' AND action='read'",f.actor.id);
    expect(await style(f)).toBeUndefined();
    // Once the private withdrawal falls outside the latest 24 episodes,
    // its exact support must remain usable in the supplemental search.
    for (let i=0;i<26;i++)
      f.seed("sketches"+i,at(3,i),"Please be honest whenever I share my sketches with you.",direct);
    expect(await style(f)).toBeUndefined();
    // Reprocessing the same event would also touch the revoked publication.
    expect(()=>f.memory.reprocess(f.actor,"wren",item.receipt.job_id!,1,"review"))
      .toThrow(expect.objectContaining({code:"not_found"}));
    expect(await style(f)).toBeUndefined();
    f.store.run("INSERT INTO memory_grants VALUES (?,'business:alex','read')",f.actor.id);
    f.memory.reprocess(f.actor,"wren",item.receipt.job_id!,1,"review");
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='business:alex' AND action='read'",f.actor.id);
    expect(await style(f)).toBeUndefined();
    f.remove("cancel");
    expect(await style(f)).toBe("candid");
  } finally {f.store.close();}
});
