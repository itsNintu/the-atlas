import {expect,test} from "bun:test";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const advice="When I feel overwhelmed, give me practical advice.";
const listen="When I feel overwhelmed, listen first.";
const revision="From now on, when I feel overwhelmed, listen first.";
const cue="I feel overwhelmed.";
const report="How did I ask you to respond when I feel overwhelmed?";
const episode={predicate:"support_preference"};
const ordinary={kind:"assertion" as const,subject:"Alex",predicate:"requests",object:"a listening response"};

// Only the original job in these histories can approve the request.
// Each subsequent job exercises the real reprocess, skip or retry path.
function history() {
  let next:"skip"|"fail"|"omit"="omit";
  const f=companionFixture(":memory:",{
    ...offline,
    async audit(){return next==="skip" ? {choice:"session_context",model:"authored",confidence:1,elapsed_ms:0} : undefined},
    async curate(){
      if (next==="fail") throw new Error("Interrupted synthetic review");
      return {decisions:[]};
    },
  });
  const run=async(job:string,outcome:typeof next)=>{
    next=outcome;
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status)
      .toBe(outcome==="skip"?"skipped":outcome==="fail"?"failed":"succeeded");
  };
  const review=(job:string)=>f.memory.reprocess(f.actor,"wren",job,1,"review").job_id;
  const read=async(extra={})=>(await f.state(cue,at(8),{...owner,...extra})).response.preference?.source.event_id;
  const ask=async(extra={})=>(await f.state(report,at(8),{...owner,...extra})).recollections?.[0]?.source.event_id;
  const cutoff=async()=>{
    const recorded_at=(await f.recall(cue,at(8),owner)).recorded_at;
    await Bun.sleep(3);
    return {recorded_at};
  };
  return {...f,review,run,read,ask,cutoff};
}

for (const claim of [episode,ordinary]) for (const conflict of [false,true]) {
  test("reprocessing preserves an approved "+claim.predicate+" "+(conflict?"conflict":"revision")+" through failure and retry",async()=>{
    const f=history();
    try {
      f.seed("older",at(1),advice,episode);
      const earlier=await f.cutoff();
      const chosen=f.seed("newer",at(4),conflict?listen:revision,claim);
      const approved=await f.cutoff();
      const expected=conflict?undefined:"newer";
      const check=async()=>{
        expect(await f.read()).toBe(expected);
        expect(await f.ask()).toBe(claim===episode?expected:undefined);
        expect(await f.read(approved)).toBe(expected);
        expect(await f.read(earlier)).toBe("older");
        expect(await f.read({valid_at:at(3)})).toBe("older");
      };
      await check();
      const job=f.review(chosen.receipt.job_id!);
      await check();
      await f.run(job,"fail");
      await check();
      f.memory.retry(f.actor,"wren",job);
      await f.run(job,"omit");
      await check();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",chosen.e.id).content).toBeNull();
      await check();
      f.remove("newer");
      expect(await f.read(approved)).toBe("older");
    } finally {f.store.close()}
  });
}

test("a later skip or reconsideration cannot move the original approval or approve a first skip",async()=>{
  const f=history();
  try {
    const chosen=f.seed("only",at(1),listen,episode);
    const approved=await f.cutoff();
    const job=f.review(chosen.receipt.job_id!);
    // No processed sources remain for the small audience optimization.
    expect(await f.read()).toBe("only");
    await f.run(job,"skip");
    expect(await f.ask(approved)).toBe("only");
    expect(await f.read()).toBe("only");
    const retry=f.review(job);
    expect(await f.read()).toBe("only");
    await f.run(retry,"skip");
    expect(await f.read()).toBe("only");
    f.remove("only");
    const first=f.event("unapproved",advice,at(4)).job_id!;
    // A staged row must not acquire authority from a later successful
    // job that never approved the request.
    const event=f.store.one("SELECT * FROM memory_events WHERE job_id=?",first);
    f.worker.apply(event,{...chosen.decision,object:advice,evidence_event_ids:[event.event_id]},
      undefined,"disabled",f.memory.authorize(f.actor,"wren"));
    expect(await f.read()).toBeUndefined();
    await f.run(first,"skip");
    expect(await f.read()).toBeUndefined();
    const reconsider=f.review(first);
    expect(await f.read()).toBeUndefined();
    await f.run(reconsider,"omit");
    expect(await f.read()).toBeUndefined();
  } finally {f.store.close()}
});

for (const shared of [true,false]) {
  test("a "+(shared?"published":"claim-free private")+" refusal survives a skipped review and reconsideration",async()=>{
    const f=history();
    try {
      f.seed("earlier",at(1),listen,episode);
      const before=await f.cutoff();
      const cancel="I withdraw my request for when I feel overwhelmed.";
      const first=shared ? f.seed("cancel",at(3),cancel,
        {...ordinary,scope:"business:alex",predicate:"takes_back",object:"that support request"}).receipt.job_id!
        : f.event("cancel",cancel,at(3)).job_id!;
      if (!shared) await f.run(first,"omit");
      const job=f.review(first);
      expect(await f.read()).toBeUndefined();
      await f.run(job,"skip");
      expect(await f.read()).toBeUndefined();
      const again=f.review(job);
      expect(await f.ask()).toBeUndefined();
      await f.run(again,"skip");
      expect(await f.read()).toBeUndefined();
      expect(await f.read(before)).toBe("earlier");
      if (shared) {
        f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='business:alex' AND action='read'",f.actor.id);
        expect(await f.read()).toBe("earlier");
        f.store.run("INSERT INTO memory_grants VALUES (?,'business:alex','read')",f.actor.id);
        expect(await f.read()).toBeUndefined();
      }
      f.remove("cancel");
      expect(await f.read()).toBe("earlier");
    } finally {f.store.close()}
  });
}

test("an explicit change during review still requires both of its original authorized statements",async()=>{
  const f=history();
  try {
    const initial=f.seed("older",at(1),advice,episode);
    const newer=f.seed("newer",at(3),listen,{...episode,change:{type:"state_change",target_ids:[initial.id]}});
    expect(await f.read()).toBe("newer");
    const job=f.review(newer.receipt.job_id!);
    expect(await f.ask()).toBe("newer");
    await f.run(job,"skip");
    expect(await f.read()).toBe("newer");
    expect(await f.read({valid_at:at(2)})).toBe("older");
    const edit=f.event("newer",revision,at(4),{revision:2});
    expect(await f.read()).toBe("older");
    await f.run(edit.job_id!,"fail");
    expect(await f.read()).toBe("older");
    f.seed("newer",at(5),revision,{...episode,confidence:.4},{revision:3});
    expect(await f.read()).toBe("older");
  } finally {f.store.close()}
});

test("a review cannot bring an overflowing request window back under its limit",async()=>{
  const f=history();
  try {
    f.seed("earlier",at(1),advice,episode);
    const unrelated="Please be honest whenever I share my illustrations with you.";
    const claim={...ordinary,object:"direct feedback",valid_from:at(2)};
    f.store.transaction(()=>{
      for (let i=0;i<8+256;i++) f.seed("other-"+i,at(2),unrelated,claim);
    });
    expect(await f.read()).toBe("earlier");
    const extra=f.seed("one-more",at(3),unrelated,claim);
    expect(await f.read()).toBeUndefined();
    const job=f.review(extra.receipt.job_id!);
    expect(await f.read()).toBeUndefined();
    await f.run(job,"skip");
    expect(await f.read()).toBeUndefined();
    f.remove("one-more");
    expect(await f.read()).toBe("earlier");
  } finally {f.store.close()}
});

test("an approved request under review still needs current visibility, admission and grants",async()=>{
  const f=history();
  try {
    const only=f.seed("only",at(1),listen,episode,{thread_id:"initial"});
    const approved=await f.cutoff();
    const job=f.review(only.receipt.job_id!);
    expect(await f.read(approved)).toBe("only");
    expect(await f.read({conversation_scope:"thread"})).toBeUndefined();
    expect(await f.read({companion_details:false})).toBeUndefined();
    f.store.run("UPDATE memory_event_controls SET visibility='excluded' WHERE event_pk=?",only.e.id);
    expect(await f.read(approved)).toBeUndefined();
    f.store.run("UPDATE memory_event_controls SET visibility='private' WHERE event_pk=?",only.e.id);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.read(approved)).rejects.toMatchObject({code:"memory_grant_required"});
    f.store.run("INSERT INTO memory_grants VALUES (?,'agent:wren','read')",f.actor.id);
    await f.run(job,"fail");
    expect(await f.read()).toBe("only");
    f.memory.reviewAdmission(f.actor,"wren",job,only.id,1,"execution_content_owner_exclusion");
    expect(await f.read()).toBeUndefined();
    expect(await f.read(approved)).toBe("only");
    f.event("guest","Hi.",at(5),{thread_id:"initial",author_id:"guest"});
    expect(await f.read(approved)).toBeUndefined();
    f.remove("only");
    expect(await f.read(approved)).toBeUndefined();
  } finally {f.store.close()}
});
