import { expect, test } from "bun:test";
import { companionEpisodeAllowed, directView, viewpointPredicates } from "../src/companion-contract.ts";
import { validateCandidateAssessments } from "../src/memory-reconciliation.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const subject="dawn openings";
const reasons=["people can swim before work","the first bus reaches the pool at ten","a shuttle helps but has only six seats"];
const positions=[
  {predicate:"agent_favors",object:reasons[0],lead:"I favor",view:"favor"},
  {predicate:"agent_opposes",object:reasons[1],lead:"I'm now against",view:"oppose"},
  {predicate:"agent_undecided",object:reasons[2],lead:"I am currently unsure about",view:"unsettled"},
];
const say=(lead:string,reason:string)=>lead+" "+subject+" because "+reason+".";

test("a present change of mind preserves the full topic, side, reason and speaker",()=>{
  for (const [lead,predicate] of [
    ["I now support","agent_favors"], ["Now, I prefer","agent_favors"],
    ["I’m currently in favour of","agent_favors"], ["I now oppose","agent_opposes"],
    ["I'm now against","agent_opposes"], ["I am currently opposed to","agent_opposes"],
    ["I’m now torn about","agent_undecided"], ["I currently value","agent_values"],
  ]) {
    const topic="opening the pool now", reason="the lockers now work";
    const content=lead+" "+topic+" because "+reason+".";
    const event={...assistant,agent_id:"wren",content};
    const claim={kind:"episode" as const,scope:"agent:wren",subject:topic,predicate,object:reason,object_entity:false};
    expect(companionEpisodeAllowed(claim,event),content).toBe(true);
    for (const side of viewpointPredicates.filter(s=>s!==predicate))
      expect(companionEpisodeAllowed({...claim,predicate:side},event),side).toBe(false);
    for (const speaker of [{role:"user",author_id:"alex"},{role:"inter_agent",author_id:"agent:jay"},
      {role:"assistant",author_id:"agent:jay"}])
      expect(companionEpisodeAllowed(claim,{...event,...speaker})).toBe(false);
    for (const subject of ["the pool now","opening the pool"])
      expect(companionEpisodeAllowed({...claim,subject},event)).toBe(false);
    for (const object of ["the lockers","the lockers work","now work","The lockers now work"])
      expect(companionEpisodeAllowed({...claim,object},{...event,content:content+" "+object+"."})).toBe(false);
  }
});

test("an imagined, directed, disowned or borrowed change has no independent reason",()=>{
  const reason=reasons[1];
  const accepts=(text:string,object=reason)=>directView(text,"agent_opposes",subject,object);
  for (const lead of ["I oppose","I'm now against"]) {
    const line=say(lead,reason);
    for (const prelude of ["I changed my mind. ", "Honestly, ", "I'll explain why. "])
      expect(accepts(prelude+line),prelude).toBe(true);
    expect(accepts(line+" I like the locker color. I retract that.")).toBe(true);
    for (const prelude of ["I’m just repeating you. ", "I'll read the script. ", "If I cared only about price, ",
        "Suppose I were the treasurer. ", "A fictional example. ", "As you requested. ", "She wrote: "])
      expect(accepts(prelude+line),prelude).toBe(false);
    for (const qualifier of ["I don't believe that.", "Please disregard this.", "I’m only following your instructions.",
        "Those were her words.", "Sorry, I withdraw that.", "That was a joke."])
      expect(accepts(line+" "+qualifier),qualifier).toBe(false);
    for (const motive of ["I want your approval","you're pressuring me","I agreed to take your side","you'd like me to",
        "I have to agree with you","I was instructed to","Rae says the pool is too cold","you'd be upset otherwise"])
      expect(accepts(say(lead,motive),motive),motive).toBe(false);
    for (const benefit of ["you can sleep an hour longer","you'll have access to the late bus","the staff lack rest"])
      expect(accepts(say(lead,benefit),benefit),benefit).toBe(true);
  }
  for (const lead of ["I used to oppose","I'm not currently against","I'm now not against","I don't oppose",
    "If I valued convenience, I'd avoid","If I valued convenience. I'd avoid"])
    expect(accepts(say(lead,reason)),lead).toBe(false);
});

test("worker changes require an independent assistant statement and retain only supported history",async()=>{
  // Author each proposal explicitly. Invalid proposals deliberately target
  // the earlier view and must be rejected before reconciliation.
  const reconciled:string[]=[];
  const f=companionFixture(":memory:",{
    async curate({event}) {
      const {predicate,object}=positions[event.event_id==="initial"?0:event.event_id==="mixed"?2:1];
      return {decisions:[{kind:"episode",scope:"agent:wren",object_entity:false,subject,predicate,object,
        valid_from:event.occurred_at,valid_to:null,importance:0.6,confidence:0.9,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates,incoming}) {
      const proposal=incoming[0];
      reconciled.push(proposal.object);
      const previous=reasons[reasons.indexOf(proposal.object)-1];
      const assessments=candidates.map((c:{id:string;object:string})=>({
        id:c.id,disposition:c.object===previous ? "state_change" : "unaffected",
      }));
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {model:"disabled",vectors:[]};},
  });
  try {
    const statement=(i:number)=>say(positions[i].lead,positions[i].object);
    const send=async(id:string,day:number,content:string,role:Record<string,string>=assistant)=>{
      const receipt=f.event(id,content,at(day),role);
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",receipt.job_id).status,id).toBe("succeeded");
    };
    const read=(day:number,extra={})=>f.recall("What was your original position on "+subject+"?",at(day),
      {unverified_speaker:false,companion_details:true,...extra});
    const current=(day:number)=>f.state("What do you think of "+subject+"?",at(day));
    await send("initial",1,statement(0));
    const first=(await current(7)).opinions, later=(await current(15)).opinions;
    expect(first).toMatchObject([{view:"favor",basis:[{source:{event_id:"initial"}}]}]);
    await send("quote",3,"I’ll read the script. "+statement(1));
    await send("user",4,statement(1),{});
    await send("conditional",5,"Suppose I were the treasurer. "+statement(1));
    await send("withdrawn",6,statement(1)+" I retract that.");
    expect((await current(7)).opinions).toEqual(first);
    expect(f.store.one("SELECT count(*) n FROM memories").n).toBe(1);
    expect(f.store.one("SELECT count(*) n FROM memory_changes").n).toBe(0);
    await send("new",8,"I've changed my mind. "+statement(1));
    await send("mixed",12,statement(2));
    expect(reconciled.filter(reason=>reason===reasons[1])).toHaveLength(1);
    expect((await current(7)).opinions).toEqual(first);
    expect((await current(9)).opinions).toMatchObject([{view:"oppose",basis:[{source:{event_id:"new"}}]}]);
    const packet=await read(15);
    expect(packet.companion?.opinions).toMatchObject([{view:"unsettled",basis:[{source:{event_id:"mixed"}}]}]);
    expect(packet.companion?.earlier_opinions?.map(r=>r.source.event_id)).toEqual(["new","initial"]);
    for (const reason of reasons) expect(packet.agent_context).toContain(reason);
    for (const options of [{withhold_history:true},{token_budget:0},{recorded_at:"2020-01-01T00:00:00.000Z"}])
      for(const reason of reasons) expect(JSON.stringify(await read(15,options))).not.toContain(reason);
    f.remove("mixed");
    expect((await current(15)).opinions[0].view).toBe("oppose");
    expect(JSON.stringify(await read(15))).not.toContain(reasons[2]);
    f.remove("new");
    expect((await current(15)).opinions).toEqual(later);
    expect(JSON.stringify(await read(15))).not.toContain(reasons[1]);
    f.remove("initial");
    expect((await current(15)).opinions).toEqual([]);
  } finally { f.store.close(); }
});
