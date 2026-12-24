import {expect,test} from "bun:test";
import {memoryTokens} from "../src/memory.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

// Authored assertions exercise the private graph and final packet. They
// do not assume that any particular extractor can generate this wording.
const details={companion_details:true,unverified_speaker:false};
const eventIds=(p:{memories:any[]})=>p.memories.map(m=>m.supports[0].event_id);
const subject="Night choir";
const first="Thursday at seven in the west gallery at Hill Hall";
const second="Friday lunchtimes in the green room at Hill Hall";
const entry=(object:string,name=subject,predicate="meets")=>({kind:"assertion" as const,subject:name,predicate,object});
const compare="Can you give me the old and new night choir times and rooms, in order?";
const both="I’ve mixed up our day choir and our night choir again. Which day and room for each?";
const single="When and where does our night choir meet?";
function choir() {
  const f=companionFixture();
  const prior=f.seed("early",at(2),"Our night choir meets on "+first+".",entry(first));
  f.seed("current",at(6),"We've moved the night choir to "+second+".",{
    ...entry(second),change:{type:"state_change",target_ids:[prior.id]},
  });
  f.seed("other",at(8),"The day choir meets in the west gallery at Hill Hall on Mondays at noon.",
    entry("Mondays at noon in the west gallery at Hill Hall","Day choir"));
  f.seed("similar",at(9),"The junior night choir is held on Saturday in the green room at Hill Hall.",
    entry("Saturday in the green room at Hill Hall","Junior night choir"));
  f.seed("story",at(9),"I bought a sandwich on Thursday in the west gallery at Hill Hall. I ate it in the green room.",
    {predicate:"personal_moment"});
  const read=(query:string,extra={},day=12)=>f.recall(query,at(day),{...details,...extra});
  return {...f,read};
}

test("an old day in a question does not move the meeting back to its old room",async()=>{
  const f=choir();
  try {
    for (const q of [single,"What time is our night choir?","Is Thursday still right for the night choir? I need the room too.",
      "Which room does our night choir meet in?"]) {
      const result=await f.read(q);
      expect(eventIds(result),q).toEqual(["current"]);
      expect(result.agent_context).toContain(second);
      expect(result.agent_context).not.toMatch(/Thursday|Monday|Saturday|west gallery|sandwich/);
    }
    expect(eventIds(await f.read(single,{},5))).toEqual(["early"]);
    expect(eventIds(await f.read("When and where did our night choir meet before?"))).toEqual(["early"]);
    expect(eventIds(await f.read("When and where is the junior night choir?"))).toEqual(["similar"]);
    for (const q of ["Where does my senior night choir meet?","When and where does her night choir meet?",
      "What held us up on the way to my night choir?","What day and room for each?","Which room is it in?"])
      expect(eventIds(await f.read(q)),q).toEqual([]);
    const history=await f.read(compare);
    expect(eventIds(history)).toEqual(["early","current"]);
    expect(history.memories.map(m=>!!m.historical)).toEqual([true,false]);
    expect(history.context.split("\n")[0]).toContain(first);
    expect(history.context.split("\n")[1]).toContain(second);
    expect(history.agent_context).not.toContain("sandwich");
    expect(eventIds(await f.read("What are the times and places for our night choir and day choir?"))).toEqual(["current","other"]);
    expect(eventIds(await f.read("Which day does the night choir meet on?"))).toEqual(["current"]);
    const activities=await f.read(both);
    expect(eventIds(activities)).toEqual(["other","current"]);
    expect(activities.context).not.toMatch(/HISTORICAL|Thursday|Saturday/);
    expect(activities.context).toContain("Mondays at noon in the west gallery at Hill Hall");
    expect(activities.context).toContain(second);
  } finally {f.store.close();}
});

test("each side of a meeting comparison is required at the selected time, audience and budget",async()=>{
  const f=choir();
  try {
    for(const query of [compare,both]){
      const full=await f.read(query);
      expect(full.tokens_used).toBe(memoryTokens(full.agent_context!));
      const token_budget=memoryTokens(full.context);
      expect(eventIds(await f.read(query,{token_budget}))).toHaveLength(2);
      for (const extra of [{token_budget:token_budget-1},{withhold_history:true},
        {conversation_scope:"thread",thread_id:"other"},{conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true},
        {recorded_at:new Date(Date.parse(full.memories[1].recorded_from)-1).toISOString()}])
        expect(eventIds(await f.read(query,extra))).toEqual([]);
      for (const frame of ["I am screen sharing. ","Please translate this. ","I'm reading from a script. "])
        expect(eventIds(await f.read(frame+query))).toEqual([]);
    }
    const waiting=f.read(compare);
    f.remove("early");
    await expect(waiting).rejects.toMatchObject({code:"memory_context_changed"});
    expect(eventIds(await f.read(compare))).toEqual([]);
    expect(eventIds(await f.read(both))).toEqual(["other","current"]);
    f.remove("current");
    expect(eventIds(await f.read(both))).toEqual([]);
    expect(eventIds(await f.read(single))).toEqual([]);
    expect(eventIds(await f.read("When and where is the day choir?"))).toEqual(["other"]);
  } finally {f.store.close();}
});

test("time, place and activity must belong to one direct unqualified account",async()=>{
  const claim="Our night choir meets on "+first+".";
  for (const [text,options] of [
    [claim,assistant],[claim,{companion_curation:false}],[claim,{metadata:{part_count:2,part_index:0}}],
    ["We rehearsed this line. "+claim,{}],["My sister says "+claim.toLowerCase(),{}],
    [claim+" I take that back.",{}],[claim+" I'm guessing.",{}],[claim+" It was cancelled.",{}],
    ["Our night choir meets on Thursday at seven in the green room at Hill Hall. Our day choir meets on Friday in the west gallery at Hill Hall.",{}],
    ["Our night choir meets in the west gallery at Hill Hall on Monday. Our day choir meets on Thursday at seven.",{}],
  ] as const) {
    const f=companionFixture();
    try {
      f.seed("unverified",at(1),text,entry(first),options);
      expect(eventIds(await f.recall(single,at(2),details)),text).toEqual([]);
      expect(eventIds(await f.recall("What time is my night choir?",at(2),details)),text).toEqual([]);
    } finally {f.store.close();}
  }
});

test("a correction and a pair of calendar dates are not evidence of a move",async()=>{
  const f=companionFixture();
  try {
    f.seed("expired",at(1),"Our night choir meets on Thursday in the gallery.",{...entry("Thursday in the gallery"),valid_to:at(3)});
    const bad=f.seed("wrong",at(3),"Our night choir meets on "+first+".",entry(first));
    expect(eventIds(await f.recall(compare,at(4),details))).toEqual([]);
    f.seed("right",at(6),"Our night choir meets on "+second+".",{
      ...entry(second),change:{type:"correction",target_ids:[bad.id]},
    });
    expect(eventIds(await f.recall(compare,at(10),details))).toEqual([]);
    const current=await f.recall(single,at(10),details);
    expect(eventIds(current)).toEqual(["right"]);
    expect(current.memories[0].corrections[0].meaning).toBe("never_true_not_former_state");
    f.seed("clash",at(9),"Our night choir meets on Thursday in the green room.",entry("Thursday in the green room"));
    expect(eventIds(await f.recall(single,at(10),details))).toEqual([]);
  } finally {f.store.close();}
});

test("a split report needs the same activity before its time and venue can be joined",async()=>{
  const f=companionFixture();
  try {
    const ask=(q:string)=>f.recall(q,at(10),details).then(eventIds);
    f.seed("hour",at(1),"Our night choir meets on Monday at 7pm.",entry("Monday at 7pm",subject,"regular_time"));
    f.seed("other",at(2),"Our day choir meets in the east hall.",entry("the east hall","Day choir","meeting_place"));
    expect(await ask("When does our night choir meet?")).toEqual(["hour"]);
    expect(await ask(single)).toEqual([]);
    f.seed("venue",at(3),"Our night choir meets in the library.",entry("the library",subject,"meeting_place"));
    expect(await ask(single)).toEqual(["hour","venue"]);
    const full=await f.recall(single,at(10),details);
    const limited=await f.recall(single,at(10),{...details,token_budget:memoryTokens(full.context)-1});
    expect(eventIds(limited)).toEqual([]);
    expect(await ask("Where does our night choir meet?")).toEqual(["venue"]);
    expect(await ask(compare)).toEqual([]);
  } finally {f.store.close();}
});
