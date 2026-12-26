import {test,expect} from "bun:test";
import {projectScores,projectStudy} from "../scripts/companion-projects.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {progressChange,progressReport,sameProject} from "../src/companion-progress.ts";
import {at,companionFixture,assistant} from "./companion-fixture.ts";

test("project studies check the complete pair, the individual step and interruptions",async()=>{
  for(const followup of [false,true]) {
    const rows=await projectStudy(followup);
    const scores=projectScores(rows);
    expect(scores.both.exact).toBe(followup?16:20);
    expect(scores.control.exact).toBe(followup?12:16);
    expect(rows.filter(r=>!r.exact)).toEqual([]);
  }
},30_000);

test("work on a component needs the entire project name, a personal intention and an actual checkpoint",()=>{
  const start="I tested my photo app's toolbar.";
  const goal="Next I'll implement the photo app filters.";
  expect(progressReport(goal,{kind:"next",topic:"photo app"})).toBe(true);
  expect(sameProject(start,goal,"photo app")).toBe(true);
  for (const earlier of [
    "I tested my video app's toolbar.","I tested the toolbar.","I wrote a review of my photo app.",
    "I failed to test my photo app's toolbar.","I tried to fix my photo app's toolbar.",
    "I asked Mira to fix the photo app.","I fixed the photo app, but I was joking.",
    "I tested the photo app. I fixed a bug.","I printed a picture of my photo app.",
    "I planned to test the photo app.","I drew an illustration of the photo app.",
  ]) expect(sameProject(earlier,goal),earlier).toBe(false);
  for(const next of [
    "I'll test the new photo app next.","Next I'll fix the video app filters.",
    "Next I'll test the filters.","I still need to test it.","Next I'll print a poster of my photo app.",
    "Next I'll install a photo app.","I will test a different photo app next.",
    "Next I'll test the photo app icon library.","Next I'll test our photo app replica.",
  ]) expect(sameProject(start,next),next).toBe(false);
  for(const line of [
    "Next I'll tell Jo about the photo app.","Next I'll set up a chat on my photo app.",
    "Next I'll test the photo app if I have time.","Maybe I'll test my photo app next.",
    "Next you'll test the photo app.","My next task is to share my password with the photo app.",
    "Next I'll test the photo app. I changed my mind.","I think my next task is to test my photo app.",
    "Next I'll test the photo app's filters. Don't tell anyone.","I will test the photo app next year.",
  ]) expect(progressReport(line,{kind:"next",topic:"photo app"}),line).toBe(false);
});

test("a different material can distinguish two parts only on a named, unambiguous update",()=>{
  const task="I still need to sew my wool sweater's sleeves.";
  const changed=progressChange(task,"wool sweater");
  for(const report of ["I finished the cotton sweater yesterday.","I sewed the cotton sweater sleeves.",
    "I sewed the cotton sweater’s sleeves today."]) {
    expect(changed(report),report).toBe(false);
    expect(progressChange(task)(report),report).toBe(true);
  }
  for(const report of ["I finished the sleeves.","I sewed my wool sweater's sleeves.",
    "I sewed the other sweater's sleeves.","I sewed the cotton sweater's sleeves instead.",
    "I put the wool sleeves on my cotton sweater.","I abandoned that project."])
    expect(changed(report),report).toBe(true);
});

test("work done with an app cannot become work on the app in either report",async()=>{
  const first="I tested the photo app menu.",next="Next I'll add the photo app filters.";
  const controls=[
    "I edited my sister's photos in my photo app.","I finished resizing a picture with the photo app.",
    "I read a tutorial on the photo app.","I printed a screenshot of my photo app.",
    "I made fun of the photo app.","I added a sticker to a photo in my photo app.",
    "I added a filter to a photo in my photo app.","I drew a map in the photo app.","I made a QR code in the photo app.",
  ];
  const plans=[
    "Next I'll edit a collage in the photo app.","Next I'll draw the village in the photo app.",
    "I still need to paint the sunrise in my photo app.","Next I'll read a guide to my photo app.",
    "Next I'll print a screenshot of the photo app.","Next I'll test the wrong photo app menu.",
  ];
  const work=[
    ["I implemented face recognition in my photo app.","Next I'll add keyboard shortcuts to my photo app."],
    ["I tested the settings in my photo app.","Next I'll implement undo in my photo app."],
    ["I fixed the login bug in my photo app.","I still need to write a guide for the photo app."],
    ["I designed the toolbar for my photo app.","Next I'll test the filters in my photo app."],
  ] as const;
  async function check(before:string,after:string,expected:boolean,step:boolean) {
    const f=companionFixture();
    try {
      for (const [event,day,text] of [["first",2,before],["next",5,after]] as const) {
        const {e,decision}=f.seed(event,at(day),text,{predicate:"personal_moment"},{thread_id:event});
        f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
        expect(companionEpisodeAllowed(decision,e),text).toBe(true);
      }
      const read=async(q:string,ids:string[])=>{
        const p=await f.recall(q,at(8),{unverified_speaker:false,companion_details:true});
        expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],before+" / "+after+" / "+q).toEqual(ids);
        expect(p.agent_context?.includes(before)??false).toBe(ids.includes("first"));
        expect(p.agent_context?.includes(after)??false).toBe(ids.includes("next"));
      };
      const ids=expected?["first","next"]:[];
      await read("Where did we leave off with my photo app and what was the next step?",ids);
      await read("Where did I leave off and what was next?",ids);
      await read("What was my next step on the photo app?",step?["next"]:[]);
    } finally {f.store.close();}
  }
  for (const text of controls) await check(text,next,false,true);
  for (const text of plans) await check(first,text,false,false);
  for (const [before,after] of work) await check(before,after,true,true);
});

test("a named component can pick the right project across threads, with a fresh check after a correction",async()=>{
  const f=companionFixture();
  try {
    const seed=(id:string,day:number,text:string,extra={})=>{
      const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"},{thread_id:id,...extra});
      f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
    };
    seed("red",1,"I attached the wool sweater's sleeves.");
    seed("blue",2,"I attached the cotton sweater's sleeves.");
    seed("neck",3,"Next I'll sew the wool sweater collar.");
    const q=(topic:string)=>"Where did I leave off with my "+topic+" and what was next?";
    async function sources(topic="wool sweater",valid=at(10)){
      const p=await f.recall(q(topic),valid,{unverified_speaker:false,companion_details:true,thread_id:"here"});
      expect(p.agent_context??"").not.toMatch(/cotton|visitor|guess|gift/i);
      return p.companion?.recollections?.map(m=>m.source.event_id)??[];
    }
    expect(await sources("sweater")).toEqual([]);
    const selection=["red","neck"];
    expect(await sources()).toEqual(selection);
    f.seed("wrong",at(5),"I guess I sewed the wool sweater collar.",{predicate:"reported"},assistant);
    f.seed("elsewhere",at(6),"I sewed the wool sweater collar for a gift.",{predicate:"reported"},
      {thread_id:"visit",author_id:"visitor"});
    expect(await sources()).toEqual(selection);
    seed("later",8,"I sewed the collar this morning.");
    expect(await sources()).toEqual([]);
    expect(await sources("wool sweater",at(7))).toEqual(selection);
    f.remove("later");
    expect(await sources()).toEqual(selection);
    f.remove("red");
    expect(await sources()).toEqual([]);
  } finally {f.store.close()}
});
