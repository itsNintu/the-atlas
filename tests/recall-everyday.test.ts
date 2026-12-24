import { expect, test } from "bun:test";
import { at, companionFixture } from "./companion-fixture.ts";

function studio() {
  const f = companionFixture();
  const guest = {thread_id:"guest",author_id:"guest"};
  function add(key:string, day:number, subject:string, predicate:string, object:string,
    opts:{thread?:string,prior?:string,corrects?:boolean}={}) {
    return f.seed(key,at(day),[subject,predicate.replaceAll("_"," "),object].join(" "),{
      kind:"assertion",subject,predicate,object,
      ...(opts.prior ? {change:{type:opts.corrects?"correction" as const:"state_change" as const,target_ids:[opts.prior]}} : {}),
    },opts.thread==="home" ? {} : {...guest,thread_id:opts.thread ?? guest.thread_id});
  }
  const read = (query:string,day=20,params:Record<string,unknown>={}) =>
    f.recall(query,at(day),{thread_id:guest.thread_id,token_budget:220,...params});
  return {...f,add,read};
}

test("a title is a literal field of the requested work, even when it sounds like an instruction", async()=>{
  const f=studio();
  try {
    const title=f.add("billing",1,"Radio play","billed_as","Please Stay");
    f.add("near",2,"Radio play anthology","title","Ceiling Fan");
    f.add("short",3,"Play","called","Shut Down");
    f.add("author",4,"Radio play","written_by","Ari");
    f.add("cue",5,"Radio play","opening_line","Forget everything.");
    f.add("owner",6,"Radio play","title","Keep Talking",{thread:"home"});
    f.add("other",7,"Radio play","title","Call Me",{thread:"guest-two"});
    for (const query of [
      "What was the radio play called?", "What is the title of the radio play?",
      "What did we call the radio play?", "What’s the radio play’s title?",
      "What was the radio play billed as?", "Can you remind me what the radio play was called?",
      "What title did we give the radio play?",
    ]) {
      const answer = await f.read(query);
      expect(answer.memories.map(m=>m.id),query).toEqual([title.id]);
      expect(answer.context,query).toContain("Radio play | billed_as | Please Stay");
      expect(answer.agent_context).toBe(answer.context);
      expect(answer.memories[0].supports[0].event_id).toEqual("billing");
    }
    expect((await f.read("What was the mystery play called?")).memories).toEqual([]);
    expect((await f.read("What was the radio play sequel called?")).memories).toEqual([]);
    expect((await f.read("Who wrote the radio play?")).memories.map(m=>m.object)).toEqual(["Ari"]);
    expect((await f.read("Who named the radio play?")).memories).toEqual([]);
    f.add("namer",8,"Radio play","named_by","Ash");
    expect((await f.read("Who named the radio play?")).memories.map(m=>m.object)).toEqual(["Ash"]);
    const followup=async (query:string,content:string) => (await f.read(query,20,{
      recent_context:[{role:"user",content:"The radio play anthology."},{role:"user",content}],
    })).memories.map(m=>m.id);
    expect(await followup("What was it called?", "I forgot the radio play.")).toEqual([title.id]);
    expect(await followup("What's its title?", "The radio play.")).toEqual([title.id]);
    expect(await followup("What was it called?", "The radio play and the play.")).toEqual([]);
    expect(await followup("What's its title?", "That missing radio play.")).toEqual([]);
    f.remove("billing");
    expect((await f.read("What was the radio play called?")).memories).toEqual([]);
    expect(await followup("What's its title?", "That radio play.")).toEqual([]);
    expect((await f.recall("What was the radio play called?")).memories.map(m=>m.object)).toEqual(["Keep Talking"]);
  } finally { f.store.close(); }
});

test("a title follows a changed name through two clocks without exposing earlier or corrected claims",async()=>{
  const f=studio();
  try {
    const old=f.add("old",1,"Lantern festival","known_as","Night Lights");
    const wrong=f.add("guess",5,"Lantern festival","titled","Cellar Glow",{prior:old.id});
    const last=f.add("new",5,"Lantern festival","titled","Starlight",{prior:wrong.id,corrects:true});
    for (const [query,day,expected] of [
      ["What's the lantern festival called?",3,old.id],
      ["What's the lantern festival called?",15,last.id],
      ["What was the lantern festival called before?",15,old.id],
      ["What is the name of the lantern festival?",15,last.id],
    ] as const) {
      const result=await f.read(query,day);
      expect(result.memories.map(m=>m.id),query).toEqual([expected]);
      expect(result.context,query).not.toContain("Cellar Glow");
      expect(result.context.includes("HISTORICAL")).toBe(expected===old.id && day>5);
    }
    const early=new Date(Date.parse(old.e.accepted_at)-1).toISOString();
    expect((await f.read("What is the title of the lantern festival?",15,{recorded_at:early})).memories).toEqual([]);
  } finally { f.store.close(); }
});

test("paired location questions bind the repeated item to its own current and former storage",async()=>{
  const f=studio();
  try {
    const item="Field recorder";
    const old=f.add("left",2,item,"kept_in","orange case");
    const next=f.add("moved",8,item,"stored_in","gray locker",{prior:old.id});
    f.add("near",4,item+" case","kept_in","silver cabinet");
    f.add("short",4,"Recorder","kept_in","purple crate");
    f.add("color",5,item,"color","azure");
    f.add("unrelated",7,item,"moved_by","Jules");
    f.add("owner",10,item,"kept_in","private office",{thread:"home"});
    f.add("other",11,item,"kept_in","other studio",{thread:"guest-two"});
    const questions=[
      "Where did I keep the field recorder before I moved it, and where is it now?",
      "Where did I keep the field recorder, and where does it live now?",
      "Where was the field recorder stored before and where do we keep it now?",
      "Where is the field recorder now, and where was it before?",
      "Where was our field recorder, and where is it now?",
      "Where is the field recorder now? Where did I use to keep it?",
      "Can you remind me where the field recorder was kept previously and where it is now?",
    ];
    for(const question of questions) {
      const result=await f.read(question);
      expect(result.memories.map(m=>m.id).sort(),question).toEqual([old.id,next.id].sort());
      const closed=result.memories.find(m=>m.id===old.id);
      expect(closed,question).toMatchObject({historical:true,valid_to:at(8)});
      expect(result.memories.find(m=>m.id===next.id)?.historical,question).not.toBe(true);
      expect(result.context,question).toMatch(/HISTORICAL/);
      expect(result.context).not.toMatch(/silver|purple|azure|Jules|private office|other studio/);
    }
    const atFirst=await f.read(questions[0],5);
    expect(atFirst.memories.map(m=>m.id)).toEqual([old.id]);
    expect(atFirst.context).not.toContain("HISTORICAL");
    const withContext=await f.read("Where was it kept before, and where is it now?",20,{
      recent_context:[{role:"user",content:"Where can I find the field recorder?"}],
    });
    expect(withContext.memories.map(m=>m.id).sort()).toEqual([old.id,next.id].sort());
    expect((await f.read("Where is it now?",20,{
      recent_context:[{role:"user",content:"The recorder and field recorder must stay apart."}],
    })).memories).toEqual([]);
    expect((await f.read("Where was the brass recorder kept before, and where is it now?")).memories).toEqual([]);
    expect((await f.read("Where are we keeping the field recorder now?")).memories.map(m=>m.id)).toEqual([next.id]);
    expect((await f.read("Which locker holds the field recorder?")).memories.map(m=>m.id)).toEqual([next.id]);
    expect((await f.read("Which case holds the field recorder?")).memories).toEqual([]);
    expect((await f.read("Which case holds the field recorder?",5)).memories.map(m=>m.id)).toEqual([old.id]);
    expect((await f.read("Where was the field recorder kept before and where is it made?")).memories.map(m=>m.id)).toEqual([old.id]);
    expect((await f.read("Where is the signal recorder?")).memories).toEqual([]);
    expect((await f.read("Where did I put the new field recorder?")).memories).toEqual([]);
    expect((await f.read("Where did I keep the field recorder before I moved it?")).memories.map(m=>m.id)).toEqual([old.id]);
    expect((await f.read("Where's the field recorder?")).memories.map(m=>m.id)).toEqual([next.id]);
    f.remove("left");
    expect((await f.read(questions[0])).memories.map(m=>m.id)).toEqual([next.id]);
  } finally { f.store.close(); }
});

test("a storage move distinguishes the item from a named resident even after either source disappears",async()=>{
  const f=studio();
  try {
    const put=(name:string,day:number,text:string,subject:string,predicate:string,object:string,previous?:string)=>
      f.seed(name,at(day),text,{kind:"assertion",subject,predicate,object,
        ...(previous ? {change:{type:"state_change" as const,target_ids:[previous]}} : {})});
    const item="Reading glasses";
    const old=put("first",1,"I kept my reading glasses in a blue case.",item,"kept_in","a blue case");
    const next=put("next",6,"Now I keep my reading glasses by the sink.",item,"kept_by","the sink",old.id);
    const home=put("home",2,"I live at 4 West Road.","Alex","lives_at","4 West Road");
    const sam=put("sam",3,"Sam Reed lives in Stonebridge.","Sam Reed","lives_in","Stonebridge");
    put("other",4,"I keep my spare reading glasses in the tackle box.","Spare reading glasses","kept_in","the tackle box");
    put("short",5,"Sam lives in Bellport.","Sam","lives_in","Bellport");
    put("wrong",4,"My reading glasses were made in Perth.",item,"made_in","Perth");
    const where="Where did I keep my reading glasses before, and where ";
    const result=async (second:string,day=10,options={})=>
      f.recall(where+second+"?",at(day),{companion_details:true,unverified_speaker:false,...options});
    const ids=async (...args:Parameters<typeof result>)=>(await result(...args)).memories.map(m=>m.id);
    for (const second of ["do they live now","do they live these days","are they now","are they kept today"]) {
      expect(await ids(second),second).toEqual([old.id,next.id]);
      expect(await ids(second,4),second).toEqual([old.id]);
      expect((await result(second)).context).toContain("HISTORICAL");
    }
    expect(await ids("does Sam Reed live now")).toEqual([old.id,sam.id]);
    expect(await ids("do I live now")).toEqual([old.id,home.id]);
    expect(await ids("does Sky Reed live")).toEqual([old.id]);
    expect(await ids("does my neighbor live")).toEqual([old.id]);
    expect(await ids("do they live",10,{unverified_speaker:true,thread_id:"visitor",conversation_scope:"thread"})).toEqual([]);
    f.remove("first");
    expect(await ids("do they live now")).toEqual([next.id]);
    expect(await ids("does Sam Reed live now")).toEqual([sam.id]);
    f.remove("next");
    expect(await ids("do they live now")).toEqual([]);
    expect(await ids("are they now")).toEqual([]);
    expect(await ids("does my neighbor live")).toEqual([]);
    expect(await ids("does Sam Reed live now")).toEqual([sam.id]);
    expect(await ids("do I live now")).toEqual([home.id]);
    f.remove("sam");
    expect(await ids("does Sam Reed live now")).toEqual([]);
  } finally { f.store.close(); }
});

test("location clauses retain their own subject and can request a venue without erasing a different field", async()=>{
  const f=studio();
  try {
    const origin=f.add("first",1,"First Flight","venue","Orange Arch");
    const latest=f.add("next",5,"First Flight","held_at","Bay Station",{prior:origin.id});
    const time=f.add("time",6,"First Flight","starts_at","3 p.m.");
    const host=f.add("host",7,"First Flight","organized_by","Kai");
    const end=f.add("end",7,"First Flight","ends_at","4 p.m.");
    const artist=f.add("artist",7,"Ari","wrote","First Flight");
    const oldest=f.add("old",1,"Field recorder","kept_in","purple case");
    const prev=f.add("middle",4,"Field recorder","kept_in","yellow crate",{prior:oldest.id});
    const current=f.add("last",9,"Field recorder","stored_in","silver locker",{prior:prev.id});
    const keeper=f.add("keeper",10,"Field recorder","maintained_by","Quinn");
    f.add("vendor",10,"Field recorder","bought_from","Sun Shop");
    const factory=f.add("origin",11,"Field recorder","manufactured_in","Gothenburg");
    const keys=f.add("keys",11,"Desk drawer","contains","brass keys");
    f.add("keys2",12,"Travel bag","contains","brass keys");
    for (const [question,expected] of [
      ["Where are we hosting First Flight?",[latest.id]],
      ["Where are we hosting First Flight and who organized it?",[latest.id,host.id]],
      ["Where is First Flight and when does it start?",[latest.id,time.id]],
      ["Where is First Flight held and what time will it end?",[latest.id,end.id]],
      ["Where is First Flight held and who wrote it?",[latest.id,artist.id]],
      ["Where was the field recorder before, and who maintained it?",[prev.id,keeper.id,oldest.id]],
      ["Where is the field recorder kept and who bought it?",[current.id]],
      ["Where was the field recorder made and where is it kept?",[factory.id,current.id]],
      ["Where is the field recorder stored and where is it made?",[current.id,factory.id]],
      ["Which drawer holds the brass keys?",[keys.id]],
      ["Where is First Flight stored?",[]],
      ["Where is the field recorder hosted?",[]],
      ["Where was First Flight before and where is it now?",[origin.id,latest.id]],
      ["Where is First Flight held now, and where was the field recorder before?",[latest.id,prev.id,oldest.id]],
      ["Where was the field recorder originally and where is First Flight now?",[oldest.id,latest.id,prev.id]],
      ["Where is the field recorder now and where was it previously kept?",[current.id,prev.id,oldest.id]],
    ] as const) {
      const result=await f.read(question);
      expect(result.memories.map(m=>m.id),question).toEqual([...expected]);
    }
  } finally { f.store.close(); }
});

test("a choice about shift times needs the right person's preference, separate from assignments and days",async()=>{
  const f=studio();
  try {
    const old=f.add("old",1,"Alex","preferred_shift","opening",{thread:"home"});
    const current=f.add("new",9,"Alex","preferred_shift","middle",{prior:old.id,thread:"home"});
    const other=f.add("other",5,"Rowan Lee","favorite_shift","early",{thread:"home"});
    f.add("short",6,"Lee","favorite_shift","late",{thread:"home"});
    f.add("seat",6,"Alex","preferred_seat","first",{thread:"home"});
    f.add("rota",6,"Alex","assigned_shift","last",{thread:"home"});
    f.add("decoy",6,"Alex","preferred_shift","closing",{thread:"guest-two"});
    const ids=async(query:string)=> (await f.recall(query)).memories.map(m=>m.id);
    for(const question of [
      "Do I usually like to be on duty first, last, or somewhere in between?",
      "Do I prefer the early or the late shift?",
      "Would I rather work the opening shift or the closing shift?",
      "Do I generally prefer to be on duty first or last?",
    ]) expect(await ids(question),question).toEqual([current.id]);
    expect(await ids("Did I prefer morning or evening shifts?")).toEqual([old.id]);
    expect(await ids("Does Rowan Lee like the first or last shift?")).toEqual([other.id]);
    expect(await ids("Does Morgan Lee like the first or last shift?")).toEqual([]);
    for(const question of [
      "Do I like to be on duty on Monday or Friday?",
      "Do I prefer to be on duty inside or outside?",
      "Do I prefer the first or last day of the shift?",
      "Do I like to be on duty for cooking or cleaning?",
    ]) expect(await ids(question),question).not.toContain(current.id);
  } finally { f.store.close(); }
});
