import {expect,test} from "bun:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Store} from "../src/store.ts";
import {companionEpisodeAllowed,relatedEpisode} from "../src/companion-contract.ts";
import {parseSupport} from "../src/companion-support.ts";
import {possibleWithdrawal,requestStatuses,withdrawalIndex} from "../src/memory-schema.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const cheer="When I tell you about a small win, I’d love a little cheer.";
const quiet="I prefer a quiet response to good news.";
const cancel="I’m taking back my request for a cheer whenever I share good news.";
const direct={predicate:"support_preference"};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",
  object:"that support request",scope:"business:alex"};
const owner={unverified_speaker:false,companion_details:true};
const omit={...offline,async curate(){return {decisions:[]};}};

test("a new withdrawal index also covers earlier ASCII contractions on an upgraded store",()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-withdrawal-"));
  const path=join(dir,"upgrade.sqlite");
  let store:Store|undefined;
  try {
    const f=companionFixture(path);
    store=f.store;
    f.seed("take-back",at(1),cancel.replace("I’m","I'm"),direct);
    f.seed("drop",at(2),"Please drop the rule about asking me questions when I mention my garden.",direct);
    f.seed("past",at(3),"I used to ask you to listen first when I was nervous. Please stop doing that.",direct);
    const pending=f.seed("pending",at(4),cancel,direct);
    f.memory.reprocess(f.actor,"wren",pending.receipt.job_id!,1,"review");
    // Earlier indexes missed contractions, rule retirements, descriptions
    // of a previous request or a completed source under review.
    store.db.exec(`DROP INDEX ${withdrawalIndex};
      CREATE INDEX memory_preference_withdrawal_v1 ON memory_events(workspace_id,agent_id,occurred_at)
      WHERE content LIKE 'I withdraw %';
      CREATE INDEX memory_preference_withdrawal_v2 ON memory_events(workspace_id,agent_id,occurred_at)
      WHERE content LIKE '%request%';
      CREATE INDEX memory_preference_withdrawal_v3 ON memory_events(workspace_id,agent_id,occurred_at)
      WHERE content LIKE '%drop%';
      CREATE INDEX memory_preference_withdrawal_v4 ON memory_events(workspace_id,agent_id,occurred_at)
      WHERE content LIKE '%drop%' OR content LIKE '%request%';
      CREATE INDEX memory_preference_withdrawal_v5 ON memory_events(workspace_id,agent_id,occurred_at)
      WHERE status='processed' AND ${possibleWithdrawal("content")};
      CREATE INDEX memory_pending_reprocess ON memory_events(workspace_id,agent_id,occurred_at)
      WHERE status='pending' AND processed_at IS NOT NULL;`);
    store.close();
    store=undefined;
    store=new Store(path);
    expect(store.all(`SELECT event_id FROM memory_events INDEXED BY ${withdrawalIndex}
      WHERE role='user' AND author_id='alex' AND operation='upsert'
      AND ${requestStatuses} AND companion_curation=1 AND ${possibleWithdrawal("content")} ORDER BY occurred_at`)
      .map(row=>row.event_id)).toEqual(["take-back","drop","past","pending"]);
    const indexes=store.all("PRAGMA index_list(memory_events)").map(r=>r.name);
    for (const old of ["memory_preference_withdrawal_v4","memory_preference_withdrawal_v5","memory_pending_reprocess"])
      expect(indexes).not.toContain(old);
    expect(store.one("PRAGMA quick_check").quick_check).toBe("ok");
  } finally {store?.close();rmSync(dir,{recursive:true,force:true});}
});

test("complete present withdrawals remain candidates for indexed lookup",()=>{
  const f=companionFixture();
  try {
    for (const text of [cancel,cancel.replace("I’m","I'm"),cancel.replace("I’m","I am"),
      cancel.replace("I’m ","I'm\u00a0"),cancel.replace("I’m","I'ｍ"),
      "I take back my request for a little cheer when I tell you about a win.",
      "Actually, I am withdrawing my request for when I’m nervous.",
      "I'm taking my preference back about feedback on my watercolors.",
      "I withdraw my request for advice when I vent.",
      "I don't want advice when I vent anymore.",
      "I do not want advice when I vent any more.",
      "The rule for feedback on my paintings.End it.",
      "End the rule about advice when I vent.",
      "I withdraw my request for when I'm stuck.",
      "I take my preference back about support on rough days."]) {
      expect(parseSupport(text)?.withdrawn,text).toBe(true);
      expect(f.store.one(`SELECT ${possibleWithdrawal("content")} AS eligible FROM (SELECT ? AS content)`,text).eligible,text).toBe(1);
    }
    // A crowded withdrawal page withholds every older reply. Avoid
    // counting ordinary "friend" reports and positive wishes as changes.
    for (const text of ["My friend said the flowers need watering.","I want more flowers in the garden.",
      "My friend said I withdraw my request for advice when I vent.",
      "A teacher said I should cancel my request for a new timetable.",
      "Our neighbor said she would withdraw the request for an inspection."]) {
      expect(f.store.one(`SELECT ${possibleWithdrawal("content")} AS eligible FROM (SELECT ? AS content)`,text).eligible,text).toBe(0);
    }
    for (const text of [cancel+" Just for today.","She said "+cancel,"“"+cancel+"”",cancel+" This is a line from a play.",
      "I'm thinking of taking back my request for when I'm sad.",
      "I was taking back my request for when I’m sad.",
      "I am withdrawing my request for a cheer when my brother shares a win.",
      "I withdraw my request for a cheer when I am scared.",
      "I take back my request for tips when you go hiking.",
      "I don't take back my request for a cheer when I win.",
      "I'm taking back my request for a cheer.", "I'm taking back my request for a cheer if I win today.",
      "I'm taking back my request for a cheer and a hug whenever I share good news.",
      "When I vent, give me a practical tip instead of listening to music.",
      "When I vent, give her a practical tip instead of just listening.",
      "When I vent, give me a practical tip instead of just listening, but only this once."])
      expect(parseSupport(text),text).toBeUndefined();
  } finally {f.store.close();}
});

for (const route of ["episode","shared","omitted"] as const) {
  test("withdrawing a cheer leaves a quiet response alone ("+route+")",async()=>{
    for (const initial of [cheer,quiet]) {
      const f=companionFixture(":memory:",omit);
      try {
        const original=f.seed("original",at(1),initial,direct);
        const style=async(day=6)=>(await f.state("I got the job!",at(day),owner)).response.preference?.style;
        const start=initial===cheer?"celebrate":"restrained";
        expect(await style()).toBe(start);
        if (route==="omitted") {
          f.event("cancel",cancel,at(2));
          expect(await style()).toBe(start);
          expect(await f.worker.runOnce()).toBe(true);
        } else {
          const message=cancel.replace("I’m ",route==="shared" ? "I'm\u00a0" : "I'm ");
          const item=f.seed("cancel",at(2),message,route==="shared"?shared:direct);
          if (route==="episode") {
            expect(companionEpisodeAllowed(item.decision,item.e)).toBe(true);
            const prior={...original.decision,subject:"Speaker",predicate:direct.predicate,supports:[original.e]};
            expect(relatedEpisode(item.decision,prior,item.e)).toBe(initial===cheer);
          }
        }
        expect(await style(1)).toBe(start);
        const current=initial===cheer?undefined:"restrained";
        expect(await style()).toBe(current);
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(await style()).toBe(current);
        if (initial===cheer) {
          f.seed("restore",at(4),cheer,direct);
          expect(await style()).toBe("celebrate");
          f.remove("restore");
          expect(await style()).toBeUndefined();
        }
        f.remove("cancel");
        expect(await style()).toBe(start);
      } finally {f.store.close();}
    }
  });
}

test("taking back a specific action cannot reactivate a superseded one",async()=>{
  const f=companionFixture(":memory:",omit);
  try {
    const style=async()=>(await f.state("I’m venting.",at(8),owner)).response.preference?.style;
    f.seed("listen",at(1),"When I vent, please listen first.",direct);
    f.seed("switch",at(2),"From now on, when I vent, please give me practical advice.",direct);
    expect(await style()).toBe("advise");
    f.event("undo","I withdraw my request for practical advice when I vent.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await style()).toBeUndefined();
    expect((await f.recall("How did I ask you to respond when I vent?",at(8),owner)).agent_context).toBe("");
    f.remove("undo");
    expect(await style()).toBe("advise");
  } finally {f.store.close();}
});
