import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const details={companion_details:true,unverified_speaker:false};
const pairs=[
  ["shuttling guests from X to the hotel","Would you support taking guests from X to the hotel?","the station","the airport"],
  ["meeting in the pavilion when X","Would you support gathering in the pavilion when X?","it rains","it snows"],
  ["keeping parcel lockers near X","Would you support storage in parcel lockers near X?","the escalator","the elevator"],
  ["using X labels on lab samples","Would you back labels made of X on our lab samples?","copper","plastic"],
  ["opening the workshop roof X a storm","Where do you stand on letting the workshop roof open X a storm?","before","after"],
  ["replacing X","How do you feel about swapping X?","white towels with blue towels","blue towels with white towels"],
  ["saving newspaper clippings for X","Should we keep our newspaper clippings for X, in your opinion?","art students","math students"],
  ["cooling coffee with X","In your view, should coffee be chilled with X?","ice cubes","frozen grapes"],
  ["offering tax refunds to X","Would you support paying tax refunds to X this year?","new employees","employees who relocate"],
];

test("a shared object does not transfer a position across conditions, recipients or reversals",async()=>{
  for (const [proposal,invitation,left,right] of pairs) {
    for (const [one,two] of [[left,right],[right,left]]) {
      const f=companionFixture();
      try {
        const topic=(value:string)=>proposal.replace("X",value);
        const question=(value:string)=>invitation.replace("X",value);
        const seed=(value:string,first:boolean)=>{
          const subject=topic(value);
          const object=first?"the idea saves time every week":"it costs more than we can afford";
          const predicate=first?"agent_favors":"agent_opposes";
          return f.seed(first?"first":"second",at(first?1:4),(first?"I favor ":"I oppose ")+subject+" because "+object+".",
            {subject,predicate,object},assistant).id;
        };
        const sources=async(text:string,day=10)=>(await f.state(text,at(day),details))
          .opinions.flatMap(o=>o.basis.map(b=>b.source.memory_id));
        const a=seed(one,true);
        expect(await sources(question(one)),question(one)).toEqual([a]);
        expect(await sources(question(two)),question(two)).toEqual([]);
        const b=seed(two,false);
        expect(await sources(question(two),2),question(two)).toEqual([]);
        expect(await sources(question(one)),question(one)).toEqual([a]);
        expect(await sources(question(two)),question(two)).toEqual([b]);
        expect(await sources("What do you think of "+topic(one)+"?")).toEqual([a]);
        expect(await sources("Please summarize the costs of "+topic(one)+".")).toEqual([]);
        expect((await f.state(question(one),at(10))).opinions).toEqual([]);
        f.remove("first");
        expect(await sources(question(one)),question(one)).toEqual([]);
        expect(await sources(question(two)),question(two)).toEqual([b]);
      } finally { f.store.close(); }
    }
  }
},15_000);

test("a payment question can recover a related offer only with its original recipients and assistant attribution",async()=>{
  const f=companionFixture();
  try {
    const subject="offering travel stipends to new teachers",object="smaller schools can reach more applicants";
    const proposal="paying travel stipends to new teachers this month";
    const ask=(title:string)=>"Would you support "+title+"?";
    const read=(title=proposal,day=10,flags={})=>f.recall(ask(title),at(day),{...details,...flags});
    f.seed("user",at(1),"I support "+proposal+" because my route is longer.",
      {kind:"assertion",subject:"Alex",predicate:"supports",object:proposal+" because my route is longer"});
    f.seed("offer",at(3),"I favor "+subject+" because "+object+".",
      {subject,predicate:"agent_favors",object},assistant);
    const objection="the payroll cycle has closed";
    f.seed("payment",at(7),"I oppose "+proposal+" because "+objection+".",
      {subject:proposal,predicate:"agent_opposes",object:objection},assistant);
    expect((await read(proposal,2)).companion?.opinions).toEqual([]);
    const early=await read(proposal,5);
    expect(early.companion?.opinions).toMatchObject([{topic:subject,view:"favor",related:true,
      basis:[{reason:object,source:{event_id:"offer",role:"assistant",occurred_at:at(3)}}]}]);
    expect(early.agent_context).toContain("Possibly related assistant stance");
    expect(early.agent_context).not.toMatch(/this month|payroll|my route/);
    const later=await read();
    expect(later.companion?.opinions).toMatchObject([{topic:proposal,view:"oppose",
      basis:[{reason:objection,source:{event_id:"payment",role:"assistant"}}]}]);
    expect(later.agent_context).not.toMatch(/applicants|my route/);
    f.remove("payment");
    expect((await read()).agent_context).toBe(early.agent_context);
    for (const title of [
      "paying travel stipends to teachers this month","paying travel stipends to new teachers only",
      "paying travel stipends to new teachers next month","paying travel stipends from new teachers this month",
      "paying smaller travel stipends to new teachers this month","withholding travel stipends from new teachers this month",
      "not paying travel stipends to new teachers this month",
    ]) {
      const p=await read(title);
      expect(p.companion?.opinions,title).toEqual([]);
      expect(p.agent_context).not.toContain(object);
    }
    for (const flags of [{withhold_history:true},{companion_details:false},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"}])
      expect((await read(proposal,10,flags)).companion?.opinions).toEqual([]);
    f.remove("offer");
    const different="ending travel stipends for new teachers";
    f.seed("cut",at(4),"I favor "+different+" because funding has run out.",
      {subject:different,predicate:"agent_favors",object:"funding has run out"},assistant);
    for (const day of [5,10]) expect((await read(proposal,day)).companion?.opinions).toEqual([]);
  } finally { f.store.close(); }
});

test("an offer can locate a related payment without treating visits as money",async()=>{
  const f=companionFixture();
  try {
    const topic="paying relocation bonuses to night nurses",visits="offering visits to night nurses";
    for (const [key,subject] of [["bonus",topic],["visits",visits]]) {
      const object="the hospital is hard to reach";
      f.seed(key,at(2),"I oppose "+subject+" because "+object+".",
        {subject,predicate:"agent_opposes",object},assistant);
    }
    const read=async(title:string)=>(await f.state("Would you support "+title+"?",at(10),details)).opinions;
    expect(await read("offering relocation bonuses to night nurses")).toMatchObject([{topic,related:true,
      view:"oppose",basis:[{source:{event_id:"bonus",role:"assistant"}}]}]);
    for (const title of ["offering relocation bonuses to day nurses","paying visits to night nurses this week",
      "offering relocation bonuses to night nurses after induction","delaying relocation bonuses for night nurses"])
      expect(await read(title),title).toEqual([]);
  } finally { f.store.close(); }
});
