import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";

const details={companion_details:true,unverified_speaker:false};
const ids=(p:{memories:any[]})=>p.memories.map(m=>m.supports[0].event_id).sort();
const claim=(predicate:string,object:string,subject="Alex")=>({kind:"assertion" as const,subject,predicate,object});
const previous=[
  "What was my original salsa lesson date?",
  "What day was my salsa lesson originally scheduled for?",
  "Which day was my salsa lesson set for before it got postponed?",
  "Could you remind me of the previous time for the salsa lesson?",
];
const cause=[
  "Why did I postpone my salsa lesson?",
  "What prompted me to reschedule my salsa lesson?",
  "Why was my salsa lesson delayed?",
];
const current="What is the current date for my salsa lesson?";

test("a plan can survive the withdrawal of its earlier date and reason independently",async()=>{
  const f=companionFixture();
  try {
    const field="salsa_lesson_plan";
    const early=f.seed("early",at(1),"My salsa lesson is scheduled for May 11 at four.",claim(field,"May 11 at four"));
    f.seed("later",at(3),"I've rescheduled my salsa lesson for May 25 at six.",{
      ...claim(field,"May 25 at six"),change:{type:"state_change",target_ids:[early.id]},
    });
    const read=(query:string,day=10,extra={})=>f.recall(query,at(day),{...details,...extra});
    expect(ids(await read(current,2))).toEqual(["early"]);
    expect(ids(await read(current))).toEqual(["later"]);
    expect(ids(await read("What are the previous and current dates for my salsa lesson?"))).toEqual(["early","later"]);
    f.seed("cause",at(4),"I postponed my salsa lesson because the studio was being repainted.",
      claim("postponed_salsa_lesson_because","the studio was being repainted"));
    for (const query of previous) {
      const packet=await read(query);
      expect(ids(packet),query).toEqual(["early"]);
      expect(packet.memories[0].historical).toBe(true);
    }
    for (const query of cause) expect(ids(await read(query)),query).toEqual(["cause"]);
    expect(ids(await read("When did I reschedule my salsa lesson for and why?"))).toEqual(["cause","later"]);
    expect(ids(await read("What date was my salsa lesson before the change, and why did I postpone it?"))).toEqual(["cause","early"]);
    for(const options of [{withhold_history:true},{token_budget:0},{unverified_speaker:true,conversation_scope:"thread",thread_id:"away"}])
      expect(ids(await read(previous[0],10,options))).toEqual([]);
    const separate=await read("Why did I postpone my salsa lesson? When is my salsa lesson scheduled for?");
    expect(ids(separate)).toContain("later");
    expect(ids(separate)).toContain("cause");
    f.remove("early");
    for (const query of previous) expect(ids(await read(query)),query).toEqual([]);
    expect(ids(await read(cause[0]))).toEqual(["cause"]);
    f.remove("cause");
    for (const query of [...previous,...cause]) expect(ids(await read(query,10,{response_format:"native-v1"})),query).toEqual([]);
    expect(ids(await read(current))).toEqual(["later"]);
  } finally { f.store.close(); }
});

test("a shared word cannot transfer a different lesson's old plan or reason",async()=>{
  const f=companionFixture();
  try {
    for (const activity of ["salsa lesson","advanced salsa lesson","piano lesson"]) {
      const field=activity.replaceAll(" ","_");
      const early=f.seed(activity+"-old",at(1),"My "+activity+" was set for May 11.",claim(field+"_plan","May 11"));
      f.seed(activity+"-new",at(3),"I moved my "+activity+" to May 25.",{
        ...claim(field+"_plan","May 25"),change:{type:"state_change",target_ids:[early.id]},
      });
      f.seed(activity+"-why",at(4),"I moved my "+activity+" because the hall closed.",
        claim("moved_"+field+"_because","the hall closed"));
    }
    for (const topic of ["salsa lesson","advanced salsa lesson","beginner salsa lesson","lesson"]) {
      const known=topic==="salsa lesson" || topic==="advanced salsa lesson";
      const old="What was my original "+topic+" date?";
      const why="Why did I move my "+topic+"?";
      expect(ids(await f.recall(old,at(10),details)),old).toEqual(known?[topic+"-old"]:[]);
      expect(ids(await f.recall(why,at(10),details)),why).toEqual(known?[topic+"-why"]:[]);
    }
  } finally { f.store.close(); }
});

test("a correction cannot establish an earlier date, while a combined assertion can give a reason",async()=>{
  const f=companionFixture();
  try {
    const before=f.seed("incorrect",at(1),"My salsa lesson is on May 11.",claim("date","May 11","Salsa lesson"));
    f.seed("fixed",at(4),"The salsa lesson is on May 25. May 11 was a mistake.",{
      ...claim("date","May 25","Salsa lesson"),change:{type:"correction",target_ids:[before.id]},
    });
    expect(ids(await f.recall(previous[0],at(10),details))).toEqual([]);
    f.seed("fencing",at(5),"We postponed our fencing practice to Friday because of the rain.",
      claim("scheduled_for","Friday because of the rain","Fencing practice"));
    expect(ids(await f.recall("Why did we postpone our fencing practice?",at(10),details))).toEqual(["fencing"]);
  } finally { f.store.close(); }
});
