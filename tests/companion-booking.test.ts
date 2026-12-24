import {expect,test} from "bun:test";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const details={companion_details:true,unverified_speaker:false};
const subject="Ceramics course";
const venue=(object:string,predicate="booked_at")=>({kind:"assertion" as const,subject,predicate,object});
const first="I booked my ceramics course at Pike Road. It's my first booking.";
const query="Where is my ceramics course booked?";
const change="Where did I first book my ceramics course and where did I move it to?";
const reminder="I still have a reminder to book the ceramics course. Based on what I last told you, do I still need it?";
const ids=(r:{memories:any[]})=>r.memories.map(m=>m.supports[0].event_id);

function bookings() {
  const f=companionFixture();
  const start=f.seed("start",at(2),first,venue("Pike Road"));
  const second=f.seed("moved",at(4),"I moved my ceramics course to Ivy Hill.",{
    ...venue("Ivy Hill"),change:{type:"state_change",target_ids:[start.id]},
  });
  const read=(q=query,day=20,over={})=>f.recall(q,at(day),{...details,...over});
  return {...f,read,second};
}

test("a move can be historical at both ends while a reminder calls for the latest status",async()=>{
  const f=bookings();
  try {
    const wait=f.seed("wait",at(5),"I'm on the waiting list for the ceramics course. I have no booking at the moment.",{
      ...venue("waiting list with no booking","booking_status"),change:{type:"state_change",target_ids:[f.second.id]},
    });
    const latest=f.seed("new",at(7),"My ceramics course is booked at High Barn.",{
      ...venue("High Barn"),change:{type:"state_change",target_ids:[wait.id]},
    });
    f.seed("finished",at(8),"The ceramics course is finished and I have no further bookings.",{
      ...venue("completed with no further booking","booking_status"),change:{type:"state_change",target_ids:[latest.id]},
    });
    f.seed("teacher",at(9),"Mia is my ceramics course tutor.",{...venue("Mia","ceramics_course_tutor"),subject:"Alex"});
    f.seed("other",at(10),"I booked my summer ceramics course at Quarry Lane.",{...venue("Quarry Lane"),subject:"Summer ceramics course"});
    f.seed("lesson",at(11),"I saw a lovely bowl at Woodland Park when I went to book my ceramics course.",{predicate:"personal_moment"});
    for(const [day,want] of [[2,"start"],[4,"moved"],[6,"wait"],[7,"new"],[8,"finished"]] as const) {
      expect(ids(await f.read(reminder,day))).toEqual([want]);
      expect(ids(await f.read("Do I have a ceramics course booked?",day))).toEqual([want]);
      expect(ids(await f.read(query,day))).toEqual(day===6||day===8 ? [] : [want]);
    }
    const r=await f.read(change);
    expect(ids(r)).toEqual(["start","moved"]);
    expect(r.memories.map(m=>m.historical)).toEqual([true,true]);
    expect(r.agent_context?.match(/HISTORICAL/g)).toHaveLength(2);
    expect(r.agent_context).not.toMatch(/Mia|Woodland|High Barn|Quarry Lane/);
    expect((await f.read(reminder)).agent_context).not.toMatch(/Mia|Woodland|Hill|Barn|Lane|Road/);
    expect(ids(await f.read("Where did I originally book my ceramics course?"))).toEqual(["start"]);
    expect(ids(await f.read("Where did I end up booking the ceramics course?",7))).toEqual(["new"]);
    expect(ids(await f.read("Where is my winter ceramics course booked?",7))).toEqual([]);
  } finally {f.store.close();}
});

test("a location needs the speaker, booking and venue in one unambiguous account",async()=>{
  const f=companionFixture();
  try {
    const decoys=[
      ["My niece booked her ceramics course at North Hall.",{}],
      ["I’m not sure. I booked my ceramics course at North Hall.",{}],
      ["I booked my ceramics course at North Hall. The booking fell through.",{}],
      ["I booked my ceramics course at North Hall. I later changed it.",{}],
      ["I booked my ceramics course at South Hall.",{}],
      ["Mira said: “I booked my ceramics course at North Hall.”",{}],
      ["My ceramics course is booked at North Hall.",assistant],
      ["I booked my ceramics course at North Hall.",{thread_id:"visitor",author_id:"visitor"}],
      ["I booked my ceramics course at North Hall.",{companion_curation:false}],
    ] as const;
    for(const [i,[line,options]] of decoys.entries()) {
      const label="North Hall "+String.fromCharCode(65+i);
      f.seed("other"+i,at(2),line.replace("North Hall",label),venue(label),options);
    }
    const ask=()=>f.recall(query,at(20),details).then(ids);
    expect(await ask()).toEqual([]);
    f.seed("mine",at(5),first,venue("Pike Road"));
    expect(await ask()).toEqual(["mine"]);
    f.seed("also",at(6),"I booked my ceramics course at Long Field.",venue("Long Field"));
    expect(await ask()).toEqual([]);
  } finally {f.store.close();}
});

test("neighboring dates and corrections do not imply a move",async()=>{
  for (const correction of [false,true]) {
    const f=companionFixture();
    try {
      const old=f.seed("old",at(1),first,{...venue("Pike Road"),...(!correction?{valid_to:at(3)}:{})});
      f.seed("new",at(3),"I moved my ceramics course to South Lake.",{
        ...venue("South Lake"),...(correction?{change:{type:"correction",target_ids:[old.id]}}:{}),
      });
      expect(ids(await f.recall(change,at(10),details))).toEqual([]);
      expect(ids(await f.recall(query,at(10),details))).toEqual(["new"]);
    } finally {f.store.close();}
  }
});

test("an appointment history needs both sources across budget, audience, cutoff and deletion",async()=>{
  const f=bookings();
  try {
    const r=await f.read(change);
    expect(ids(r)).toEqual(["start","moved"]);
    const token_budget=memoryTokens(r.context)-1;
    for(const extra of [{token_budget},{withhold_history:true},{conversation_scope:"thread",thread_id:"fresh"},
        {recorded_at:new Date(Date.parse(r.memories[1].recorded_from)-1).toISOString()}])
      expect(ids(await f.read(change,20,extra))).toEqual([]);
    for(const prefix of ["Translate this. ","My screen is public. ","Do not use my history. "])
      expect(ids(await f.read(prefix+change))).toEqual([]);
    const pending=f.read(change);
    f.remove("start");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed"});
    expect(ids(await f.read(change))).toEqual([]);
    expect(ids(await f.read(query))).toEqual(["moved"]);
    f.remove("moved");
    expect(ids(await f.read(query))).toEqual([]);
  } finally {f.store.close();}
});
