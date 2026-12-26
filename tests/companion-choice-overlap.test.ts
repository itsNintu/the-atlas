import {expect,test} from "bun:test";
import {narrowerTask,overlappingSubjects} from "../src/companion-support-scope.ts";
import {parseSupport} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const request=(when:string)=>"Whenever "+when+", ask about my priorities.";
const pair="I'm torn between two options";
const course="I need help choosing a course";
const art="I need help choosing an art course";
const courses="I'm torn between two courses";
const mixed="I'm torn between taking an art course and attending a writing course.";
const twoArt="I'm torn between two art courses.";

async function withdraw(f:ReturnType<typeof companionFixture>,legacy:boolean,id:string,day:number,when:string,action:string) {
  const text="I withdraw my request "+action+" when "+when+".";
  expect(parseSupport(text)?.withdrawn).toBeTrue();
  if (legacy) {
    const {e}=f.seed(id,at(day),text,episode);
    f.store.run("DELETE FROM memory_preference_sources WHERE event_pk=?",e.id);
  } else {
    f.event(id,text,at(day));
    expect(await f.worker.runOnce()).toBeTrue();
  }
}

for (const [usual,exception,both,unaffected] of [
  [course,pair,courses+".","I'm torn between three courses."],
  [pair,course,courses+".","I'm torn between two workshops."],
  [courses,art,twoArt,courses+"."],
  [art,courses,twoArt,"I'm torn between three art courses."],
] as const) for (const legacy of [false,true]) {
  test((legacy?"a private episode":"a retained marker")+" for “"+exception+"” limits “"+usual+"” only where they overlap",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const chosen=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
      const check=async(expected?:string,elsewhere="usual")=>{
        expect(await chosen(both),both).toBe(expected);
        expect(await chosen(unaffected),unaffected).toBe(elsewhere);
      };
      f.seed("usual",at(1),request(usual),episode);
      await check("usual");
      await withdraw(f,legacy,"different",2,exception,"for one practical step");
      await check("usual");
      await withdraw(f,legacy,"stop",3,exception,usual===course || usual===courses ? "for" : "to ask what matters most");
      await check();
      expect((await f.state(both,at(2),owner)).response.preference?.source.event_id).toBe("usual");
      if (usual===courses) expect(await chosen(mixed)).toBeUndefined();
      f.seed("tied",at(3),request(exception),episode);
      await check();
      f.remove("tied");
      f.seed("renew",at(4),request(exception),episode);
      await check("renew");
      // Naming one art course can preserve the refusal. Only two
      // matching items can activate the renewed art-course request.
      if (usual===courses) expect(await chosen(mixed)).toBeUndefined();
      if (!legacy) {
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
        await check("renew");
      }
      f.seed("repeat",at(5),request(usual),episode);
      // A later repeat is eligible only while the exact renewal still stands.
      await check("repeat","repeat");
      f.remove("renew");
      await check(undefined,"repeat");
      f.remove("repeat");
      await check();
      f.remove("stop");
      await check("usual");
      if (usual===courses) expect(await chosen(mixed)).toBe("usual");
    } finally {f.store.close()}
  });
}

test("overlap cannot rank a request higher, change the count or erase a qualifier",async()=>{
  const rule=(when:string)=>parseSupport(request(when))!;
  for (const [a,b] of [[pair,course],[courses,art],["I'm torn between courses",art]]) {
    expect(overlappingSubjects(rule(a),rule(b))).toBeTrue();
    expect(overlappingSubjects(rule(b),rule(a))).toBeTrue();
    expect(narrowerTask(rule(a),rule(b))).toBeFalse();
    expect(narrowerTask(rule(b),rule(a))).toBeFalse();
  }
  for (const [a,b] of [[courses,course],[courses,"I'm torn between courses"],
      [courses,"I'm torn between three art courses"],[courses,"I need help choosing an art workshop"],
      [courses,pair],[pair,"I go in circles over a decision"]])
    expect(overlappingSubjects(rule(a),rule(b)),a+" / "+b).toBeFalse();
  const f=companionFixture();
  try {
    const chosen=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
    f.seed("course",at(1),request(course),episode);
    f.seed("pair",at(2),"Whenever I'm torn between two options, ask which option I'd regret missing.",episode);
    expect(await chosen(courses+".")).toBeUndefined();
    expect(await chosen("I'm torn between three courses.")).toBe("course");
    expect(await chosen("I'm torn between two workshops.")).toBe("pair");
    expect(await chosen("I'm torn between a concert and an art course.")).toBe("pair");
  } finally {f.store.close()}
});

for (const legacy of [false,true]) for (const repeatFirst of [true,false]) {
  test((legacy?"an earlier":"a retained")+" refusal preserves another action "+(repeatFirst?"after":"before")+" a repeated request",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const chosen=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
      const check=async(expected?:string)=>{
        expect(await chosen(courses+".")).toBe(expected);
        expect(await chosen("I'm torn between two workshops.")).toBe(expected);
        expect(await chosen("I'm torn between three courses.")).toBe("repeat");
      };
      f.seed("usual",at(1),request(course),episode);
      await withdraw(f,legacy,"stop",2,pair,"to ask what matters most");
      expect(await chosen(courses+".")).toBeUndefined();
      f.seed("repeat",at(repeatFirst?3:4),request(course),episode);
      f.seed("other",at(repeatFirst?4:3),"Whenever "+pair+", ask which option I'd regret missing.",episode);
      await check("other");
      f.remove("other");
      await check();
      f.seed("renew",at(5),request(pair),episode);
      await check("renew");
      f.remove("renew");
      await check();
    } finally {f.store.close()}
  });
}

for (const [first,second] of [[true,true],[false,false],[true,false],[false,true]]) {
  test("both overlapping requests must be renewed after two refusals ("+
      [first,second].map(old=>old?"episode":"marker").join(", ")+")",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const chosen=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
      const check=async(both?:string,triplet?:string,workshops?:string)=>{
        expect(await chosen(courses+".")).toBe(both);
        expect(await chosen("I'm torn between three courses.")).toBe(triplet);
        expect(await chosen("I'm torn between two workshops.")).toBe(workshops);
      };
      await withdraw(f,first,"stop-course",1,course,"for");
      await withdraw(f,second,"stop-pair",2,pair,"to ask what matters most");
      f.seed("pair",at(3),request(pair),episode);
      await check(undefined,undefined,"pair");
      f.seed("course",at(4),request(course),episode);
      await check("course","course","pair");
      f.remove("pair");
      await check(undefined,"course");
      f.remove("stop-pair");
      await check("course","course");
    } finally {f.store.close()}
  });
}
