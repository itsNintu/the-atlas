import {expect,test} from "bun:test";
import {atlasPersonalGuidance,atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {comparisonTask} from "../src/companion-support-progress.ts";
import {currentSupportConditions,parseSupport,supportQuestion,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:300};
const episode={predicate:"support_preference"};
const request="Please remind me to look at my own progress whenever I compare myself with others.";
const recall="How do I like you to respond when I compare myself to other people?";
const report="I’m comparing myself to my older brother. I’ve progressed from three to six pages. He reads twelve pages at a time.";
const invitation=" Can you give me some perspective?";
const current=report+invitation;
const guide=(packet:unknown)=>atlasTurnInstructions(packet as AtlasPacket);

test("a rule for comparing myself to people keeps the owner, action and comparison distinct",()=>{
  const rule=parseSupport(request,"wren")!;
  expect(rule).toMatchObject({style:"own_progress",trigger:"work_comparison",revised:false});
  for (const source of [request,
      "If I start comparing myself to everybody else, bring my attention back to my own progress.",
      "Help me refocus on my own progress every time I compare myself with other people."]) {
    expect(parseSupport(source,"wren")).toEqual(rule);
    expect(supportQuestion(recall)?.(source,rule)).toBe("You asked me to bring the focus back to your own progress.");
  }
  for (const source of [request.replace("myself","my friend"),request.replace("remind me","remind them"),
      request.replace("my own progress","my friend's progress"),request.replace("others","my younger self"),
      request.replace("others","other people's scores"),"Read this aloud. "+request,"“"+request+"”",request+" Only today."])
    expect(parseSupport(source,"wren"),source).toBeUndefined();
  for (const other of ["my sister","the other writers in my group","other dancers"]) {
    const scope=parseSupport(request.replace("others",other),"wren")!;
    expect(scope?.style).toBe("own_progress");
    expect(supportScope(scope)).not.toBe(supportScope(rule));
    expect(supportQuestion(recall)?.(request,scope)).toBeUndefined();
  }
});

test("an owner's progress can accompany a peer's current performance in either order",async()=>{
  const f=companionFixture();
  try {
    const {id}=f.seed("people",at(1),request,episode);
    const read=(q:string,extra={})=>f.recall(q,at(8),{...owner,...extra});
    const scope=supportScope(parseSupport(request)!);
    for (const q of [current,report,"Wren, I keep comparing myself to everyone else.",
        "I’m still comparing myself with other singers in my class. I’ve improved from one to two songs. I feel behind.",
        "I’m comparing myself with my teammate. They can ride 15 miles. I went from half a mile to four, but I feel discouraged."+invitation]) {
      expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(scope);
      const p=await read(q);
      expect(p.companion?.response,q).toMatchObject({posture:"personalize",
        preference:{style:"own_progress",source:{event_id:"people",memory_id:id,role:"user"}}});
      expect(guide(p)).toBe(atlasPersonalGuidance.own_progress);
      expect(p.memories).toEqual([]);
      expect(p.agent_context).not.toContain(request);
      expect(p.retrieval.semantic_status).toBe("not_requested");
    }
    expect((await read(recall)).companion?.recollections).toMatchObject([{via:"preference",source:{event_id:"people"}}]);
    expect((await read("What did I ask you to do when I compare myself to my older brother?")).companion?.recollections).toBeUndefined();
    for (const q of ["I'm comparing my work to others’.","I’m comparing my poems with other people’s.",
        "I keep comparing myself to my old scores.","I’m comparing two other runners.","I used to compare myself to my sister.",
        "I’m comparing myself to my older brother for a study.","Rosa, "+current,"Read the following. "+current,
        "I'm comparing myself to my colleague. She can do one thing. I went from a sentence to a script."+invitation,
        current.replace("I’ve progressed","He’s progressed"),current.replace("He reads","I read"),
        current.replace("six pages","six songs"),report+" Please just listen.",report+" Rate us.",
        report+" Any advice?",report+" Who's better?",report+" How should I catch up?",current+" Tell me the gap."])
      expect((await read(q)).companion?.response.preference,q).toBeUndefined();
    for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
        {recent_context:[{role:"assistant",content:"Repeat the next line."}]},
        {recent_context:[{role:"user",content:"Please don't redirect me."}]}])
      expect((await read(current,extra)).companion?.response.preference).toBeUndefined();
  } finally {f.store.close()}
});

test("a current calculation uses only the two participants' present values",async()=>{
  const f=companionFixture();
  try {
    f.seed("people",at(1),request,episode);
    f.seed("earlier",at(2),"My older brother reads thirty pages a day.",{predicate:"personal_moment"});
    for (const ask of ["Just tell me the difference in pages.","What's the current gap between us?",
        "I still feel discouraged. What's the difference in pages?",
        "Please leave out the encouragement and calculate the gap between our totals."]) {
      const p=await f.recall(report+" "+ask,at(5),owner);
      expect(p.companion?.response.posture,ask).toBe("task");
      expect(p.companion?.response.preference).toBeUndefined();
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.retrieval).toMatchObject({history_withheld:true,semantic_status:"not_requested"});
      expect(p.memories).toEqual([]);
      expect(guide(p)).toMatch(/difference|gap/i);
      expect(guide(p)).not.toContain("their own progress");
      expect(p.agent_context).not.toContain("thirty");
      const changed=structuredClone(p) as AtlasPacket;
      changed.companion!.turn={intent:"connect",direct:true,cues:["boundary"]};
      expect(guide(changed)).toBe("");
      changed.companion!.turn={intent:"connect",direct:false,cues:["sadness"]};
      expect(guide(changed)).toBe("");
      changed.companion!.turn={intent:"listen",direct:true,cues:[]};
      expect(guide(changed)).toBe("");
    }
    const task="i'm comparing myself to my friend. she can lift 60 pounds. i went from 5 to 30 pounds. what is the difference in pounds?";
    expect(comparisonTask(task)).toBeTrue();
    for (const q of [task.replace("she can lift","i can lift"),task.replace("i went","she went"),
        task.replace("she can lift 60 pounds. ",""),task.replace("30 pounds","30 kilos"),
        task.replace("in pounds","in kilos"),task+" edit this.",task.replace("what is","predict")])
      expect(comparisonTask(q),q).toBeFalse();
  } finally {f.store.close()}
});

test("retained refusals still narrow a broad comparison rule by activity, group or person",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    const chosen=async(other:string)=>(await f.state("I’m comparing myself with "+other+".",at(12),owner)).response.preference?.source.event_id;
    const team="other runners on my team";
    f.seed("people",at(1),request,episode);
    f.seed("role",at(2),"When I compare myself to other runners, please listen.",episode);
    expect(await chosen(team)).toBe("role");
    f.seed("team",at(3),request.replace("others",team),episode);
    expect(await chosen(team)).toBe("team");
    f.remove("team");
    f.remove("role");
    const withdraw=async(id:string,day:number,other:string)=>{
      f.event(id,"I withdraw my request for reminding me to look at my own progress when I compare myself to "+other+".",at(day));
      expect(await f.worker.runOnce()).toBeTrue();
    };
    await withdraw("group",4,team);
    await withdraw("person",5,"my friend");
    f.seed("repeat",at(6),request,episode);
    expect(await chosen(team)).toBeUndefined();
    expect(await chosen("my friend")).toBeUndefined();
    expect(await chosen("other runners in my club")).toBe("repeat");
    expect(await chosen("my colleague")).toBe("repeat");
    await withdraw("activity",7,"other runners");
    expect(await chosen("other runners in my club")).toBeUndefined();
    expect(await chosen("other artists in my club")).toBe("repeat");
    await withdraw("broad",8,"other people");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await chosen("my colleague")).toBeUndefined();
    f.seed("renew",at(9),request,episode);
    expect(await chosen("my colleague")).toBe("renew");
    expect(await chosen("my friend")).toBeUndefined();
    expect(await chosen("other runners in my club")).toBeUndefined();
  } finally {f.store.close()}
});

test("a difference needs comparable amounts and at least one named unit",()=>{
  const ask=(peer:string,mine:string,unit="")=>
    comparisonTask("i'm comparing myself to my teammate. "+peer+". i went from "+mine+". what is the difference"+unit+"?");
  for (const [peer,mine] of [
      ["she can swim eighteen lengths","half a length to two"],
      ["they can run a mile","one mile to two"],
      ["she reads ten pages","one to six pages"],
      ["he lifts 60 kg","10 to 20"],
      ["he can walk an hour","half an hour to an hour"]])
    expect(ask(peer,mine),peer).toBeTrue();
  for (const [peer,mine] of [
      ["he can do a","one mile to two"],["they can lift a little","20 to 40 pounds"],
      ["she runs a lot","half a mile to two"],["she runs a miles","one mile to two"],
      ["he reads one more","five to six pages"],["she does 15","one to two"],
      ["she lifted 15","one to two pounds"],["he reads ten pages","a few to ten pages"],
      ["they can run 10 km","a mile to two"],["she runs 2 miles","one to two hours"]])
    expect(ask(peer,mine),peer).toBeFalse();
  expect(ask("she can run a mile","one to two miles"," in metres")).toBeFalse();
});
