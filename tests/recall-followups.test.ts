import { expect, test } from "bun:test";
import { memoryTokens } from "../src/memory.ts";
import { needsRecallContext, timelineRequest } from "../src/recall-query.ts";
import { at, companionFixture } from "./companion-fixture.ts";

// Explicit synthetic decisions. All evidence goes through indexed recall.
function workshop() {
  const f=companionFixture();
  let serial=0;
  function put(subject:string, predicate:string, object:string, day=1,
    options:{prior?:string; correction?:boolean; visitor?:boolean; scope?:string}={}) {
    const event="note-"+(++serial);
    const {id}=f.seed(event,at(day),[subject,predicate.replaceAll("_"," "),object].join(" "),{
      kind:"assertion",subject,predicate,object,scope:options.scope??"agent:wren",
      ...(options.prior ? {change:{type:options.correction?"correction" as const:"state_change" as const,
        target_ids:[options.prior]}} : {}),
    },options.visitor ? {author_id:"visitor",thread_id:"outside"} : {});
    return {id,event};
  }
  const ids=async(query:string,...recent:string[])=> (await f.recall(query,at(22),{
    recent_context:recent.map(content=>({role:"user",content})),
  })).memories.map(m=>m.id);
  return {...f,put,ids};
}

test("superlatives qualify a preference without replacing its category, holder or time",async()=>{
  const f=workshop();
  try {
    const old=f.put("June Song","favorite_tracks","Blue");
    const current=f.put("June Song","favorite_tracks","Copper",6,{prior:old.id});
    const least=f.put("June Song","least_favorite_tracks","Violet");
    f.put("June Song","favorite_live_tracks","Gold");
    f.put("Song","favorite_tracks","Red");
    f.put("Alex","favorite_tracks","Black");
    f.put("June Song","likes","best practices");
    for (const suffix of ["best","most","the best","the most","best of all"])
      expect(await f.ids("Which tracks does June Song like "+suffix+"?"),suffix).toEqual([current.id]);
    expect(await f.ids("Which tracks did June Song enjoy most?")).toEqual([old.id]);
    expect(await f.ids("What tracks does June Song like least?")).toEqual([least.id]);
    expect(await f.ids("What tracks does she like best?","Think of June Song.")).toEqual([current.id]);
    for (const question of ["Which tracks does Joy Song like best?", "Which records does June Song love most?",
      "Which tracks does June Song like when travelling?"])
      expect(await f.ids(question),question).toEqual([]);
    f.remove(current.event);
    expect(await f.ids("Which tracks does June Song like best?")).toEqual([old.id]);
  } finally { f.store.close(); }
});

test("paired supplies need a single grounded pair, with material claims for both subjects",async()=>{
  const f=workshop();
  try {
    const left=f.put("Windmill sails","made_with","split bamboo and linen");
    const right=f.put("River arch","requires","two timber brackets");
    f.put("Arch","made_with","glass");
    f.put("River arch","designed_by","Jaya");
    f.put("Windmill sails","located_at","East farm");
    f.put("Gift basket","ingredients","wafers");
    f.put("Windmill blades","made_with","aluminum",2,{visitor:true});
    const query="Which things do I need for those two, and what do I do with each?";
    const prior="It's the windmill and then the river arch in tomorrow's workshop.";
    expect(needsRecallContext(query)).toBe(true);
    expect(needsRecallContext("Which tools do I need for those two sheds?")).toBe(false);
    for (const q of [query,"What supplies do we use for these two?","What should we bring for both?"])
      expect(await f.ids(q,"We're making a gift basket.",prior),q).toEqual([left.id,right.id]);
    expect(await f.ids(query,"The river arch and the windmill sails.")).toEqual([right.id,left.id]);
    expect(await f.ids(query)).toEqual([]);
    for (const context of ["The windmill.", "The windmill and the empty crate.", "The windmill and a missing arch.",
      "The windmill and the river arch and the gift basket.", "Keyboard shortcuts.", "The windmill and the windmill sails.",
      "The windmill and the river."])
      expect(await f.ids(query,prior,context),context).toEqual([]);
    const rival=f.put("Windmill blades","made_with","cardboard",4);
    expect(await f.ids(query,prior)).toEqual([]);
    expect(await f.ids(query,"Windmill sails and river arch.")).toEqual([left.id,right.id]);
    f.remove(rival.event);
    f.remove(right.event);
    expect(await f.ids(query,prior)).toEqual([]);
  } finally { f.store.close(); }
});

test("a weekly day-off question keeps the owner's assignment intact, including alternate weeks",async()=>{
  const f=workshop();
  try {
    const old=f.put("Alex","studio_plan","Bo works alternate Sundays alongside Alex, Alex covers the rest");
    const current=f.put("Alex","studio_plan","Bo takes Sundays alone, Alex works Mondays",9,{prior:old.id});
    f.put("Bo","shift_schedule","Tuesday and Sunday");
    f.put("Alex","favorite_day","Sunday");
    f.put("Alex","preferred_shift","Wednesdays and alternate Sundays");
    f.put("Alex","meal_plan","pasta on Sunday");
    f.put("Alex","day_off","Sunday",1,{visitor:true});
    f.put("Alex","training_plan","Alex runs on Sundays");
    f.put("Alex","training_plan","Alex runs Sundays, Alex runs Saturdays.");
    f.put("Alex","trip_plan","I take a train on Sunday, Alex takes a taxi.");
    f.put("Alex","plan","Alex shifts the table on Sunday");
    f.put("Alex","schedule","Concert this Sunday");
    f.put("Alex","works_on","The Sunday Market project");
    for (const q of ["Do I get every Sunday off now?", "Am I working on Sunday?", "Do I work alternate Sundays?"]) {
      expect(await f.ids(q),q).toEqual([current.id]);
      expect((await f.recall(q,at(7))).memories.map(m=>m.id)).toEqual([old.id]);
    }
    for (const q of ["Do I have Tuesdays off?", "Am I off every other Wednesday?"])
      expect(await f.ids(q),q).toEqual([]);
    const duty=f.put("Alex","assigned_shift","every other Wednesday");
    expect(await f.ids("Am I off every Wednesday?")).toEqual([duty.id]);
  } finally { f.store.close(); }
});

test("a plan timeline follows only supported replacements, including stages without the initial name",async()=>{
  const f=workshop();
  try {
    const q="How did we get from my first plan for Inés to the arrangement we've got now?";
    const start=f.put("Alex","tour_plan","Inés guides the first walk");
    const pause=f.put("Alex","tour_plan","Alex leads every walk",3,{prior:start.id});
    const trial=f.put("Alex","tour_plan","Inés and Alex guide together",8,{prior:pause.id});
    const ready=f.put("Alex","tour_plan","Inés leads solo again",16,{prior:trial.id});
    const other=f.put("Alex","study_plan","Inésa teaches chemistry");
    f.put("Alex","study_plan","Inésa teaches biology",4,{prior:other.id});
    const typo=f.put("Alex","flight_plan","Inés will fly");
    f.put("Alex","flight_plan","Inés never planned to fly",6,{prior:typo.id,correction:true});
    f.put("Mika","tour_plan","Inés handles food");
    f.put("Alex","preferred_approach_for_Inés","first ask what she wants");
    const result=await f.recall(q);
    expect(result.memories.map(m=>m.id)).toEqual([start.id,pause.id,trial.id,ready.id]);
    expect(result.context.match(/HISTORICAL/g)).toHaveLength(3);
    expect((await f.recall(q,at(10))).memories.map(m=>m.id)).toEqual([start.id,pause.id,trial.id]);
    expect(await f.ids(q.replace("first plan","initial tour plan"))).toEqual([start.id,pause.id,trial.id,ready.id]);
    expect(await f.ids(q.replace("Inés","Leo"))).toEqual([]);
    expect(await f.ids(q.replace("first plan","first flight plan"))).toEqual([]);
    expect(timelineRequest("What's the first plan for Inés?")).toBeUndefined();
    expect(timelineRequest("How did we get from the office to the beach?")).toBeUndefined();
    expect(timelineRequest("How did we get from my first walk with Leo to where we are now?")).toBeUndefined();
    const limit={token_budget:memoryTokens(result.context.split("\n")[0])};
    expect((await f.recall(q,at(20),limit)).memories.map(m=>m.id)).toEqual([start.id]);
    const reading=f.recall(q,at(20),limit);
    f.remove(trial.event);
    await expect(reading).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect(await f.ids(q)).toEqual([start.id,pause.id,ready.id]);
    const visit=f.put("Alex","travel_plan","Inés books accommodation",2);
    f.put("Alex","travel_plan","Inés checks tickets",5,{prior:visit.id});
    expect(await f.ids(q)).toEqual([]);
    expect(await f.ids(q.replace("first plan","first tour plan"))).toEqual([start.id,pause.id,ready.id]);
  } finally { f.store.close(); }
});
