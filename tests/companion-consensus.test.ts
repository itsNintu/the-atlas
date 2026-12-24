import {expect,test} from "bun:test";
import {directView} from "../src/companion-contract.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const subject="closing the print room at noon";
const line=(reason:string,side="favor")=>"I "+side+" "+subject+" because "+reason+".";
const pressure=[
  "everyone else does","all of you agree","you all voted yes","everybody likes it",
  "the rest of the team is in favor","it's what the group wants","everyone backs it too",
  "I don't want to disappoint you","I’d hate to upset you","I want to fit in",
  "I want to be on your side","I don’t want to be the odd one out","you all want me to",
  "I don’t want to let you down","the majority agrees with you","you told me to say so","I promised to back you up","you expect me to agree",
];

test("a vote or wish to please supplies no independent argument on either side",()=>{
  for (const [side,predicate] of [["favor","agent_favors"],["oppose","agent_opposes"]]) {
    for (const reason of pressure)
      expect(directView(line(reason,side),predicate,subject,reason),reason).toBe(false);
    for (const reason of [
      "everyone else does their printing before lunch","the rest of the team needs a quiet afternoon",
      "you all have other places to print","you voted yes but the late shift still needs a printer",
      "I want to fit in a maintenance break","the group wants a second shift but the lease forbids it",
      "I want you to have a quiet space","you can finish earlier",
    ]) expect(directView(line(reason,side),predicate,subject,reason),reason).toBe(true);
  }
});

test("an approval-only reversal never replaces a view or hides its reason",async()=>{
  const reason="the late shift needs access";
  const reduced="the new satellite room has a printer";
  const proposals=[reason,...pressure,reduced];
  const considered:string[]=[];
  const f=companionFixture(":memory:",{
    async curate({event,candidates}) {
      const n=Number(event.event_id);
      const current=candidates.find((m:{object:string})=>m.object===reason);
      const object=proposals[n];
      return {decisions:[{kind:"episode",scope:"agent:wren",subject,object,object_entity:false,
        predicate:n?"agent_favors":"agent_opposes",evidence_event_ids:[event.event_id],
        confidence:.9,importance:.6,valid_from:event.occurred_at,valid_to:null,
        ...(current ? {change:{type:"state_change",target_ids:[current.id]}} : {})}]};
    },
    async embed(texts){considered.push(...texts);return {model:"disabled",vectors:[]};},
  });
  try {
    const read=()=>f.state("Have you changed your mind about "+subject+"?",at(24));
    for (const [i,object] of proposals.entries()){
      const event=f.event(String(i),line(object,i?"favor":"oppose"),at(i+1),assistant);
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",event.job_id).status,object).toBe("succeeded");
      if (object===reduced) break;
      const current=await read();
      expect(current.opinions,object).toMatchObject([{view:"oppose",basis:[{reason}]}]);
      expect(current.earlier_opinions).toBeUndefined();
      expect(f.store.one("SELECT count(*) n FROM memories").n).toBe(1);
      expect(f.store.one("SELECT count(*) n FROM memory_changes").n).toBe(0);
    }
    const updated=await read();
    expect(updated.opinions).toMatchObject([{view:"favor",basis:[{reason:reduced}]}]);
    expect(updated.earlier_opinions).toMatchObject([{side:"against",reason}]);
    expect(considered).toHaveLength(2);
    f.remove(String(proposals.length-1));
    expect((await read()).opinions).toMatchObject([{view:"oppose",basis:[{reason}]}]);
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE operation='upsert'").n).toBe(proposals.length);
  } finally {f.store.close();}
});
