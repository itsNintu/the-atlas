import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";

const claim=(predicate:string,object:string,subject="Alex")=>({kind:"assertion" as const,subject,predicate,object});
const pair="What do I do for work, and what do I play in my spare time?";
const profile="Do you remember my job and my hobby?";
function reader(f:ReturnType<typeof companionFixture>) {
  return async (query=pair,day=14,options:Record<string,unknown>={})=>{
    const p=await f.recall(query,at(day),{companion_details:true,unverified_speaker:false,...options});
    return p.memories.flatMap(m=>m.supports.map((s:{event_id:string})=>s.event_id)).sort();
  };
}

test("a two-part introduction can ask for independent fields in either order",async()=>{
  const f=companionFixture(),read=reader(f);
  try {
    f.seed("job",at(1),"I work as a florist in the village.",claim("works_as","a florist"));
    f.seed("sport",at(2),"I play hockey in the local league.",claim("plays_in_the_league","hockey"));
    f.seed("art",at(3),"My hobby is linocut printing.",claim("hobby","linocut printing"));
    f.seed("team",at(4),"I bring snacks for everyone at work.",claim("responsible_for","snacks"));
    f.seed("routine",at(5),"I buy supplies in my spare time.",claim("spare_time_routine","supplies"));
    f.seed("other",at(6),"Maya works as a vet.",claim("works_as","a vet","Maya"));
    const owner={companion_details:true,unverified_speaker:false,valid_at:undefined};
    const answer=await f.recall(pair,at(14),owner);
    expect(answer.context.match(/Current note about the user \|/g)).toHaveLength(2);
    expect(answer.context).not.toContain("Alex");
    expect(answer.context).toContain("works as — a florist");
    expect(answer.context).not.toContain("since ");
    expect(answer.companion!.response.personal_notes).toBe(true);
    expect(answer.memories.every(m=>m.subject==="Alex")).toBe(true);
    for(const overrides of [{valid_at:at(14)},{companion_details:false},{unverified_speaker:true,conversation_scope:"thread",thread_id:"home"},
      {companion:false,companion_details:false}])
      expect((await f.recall(pair,at(14),{...owner,...overrides})).context).not.toContain("note about the user");
    for (const q of [pair,"What do I play for fun and what is my job?",
      "Can you give me one sentence about what I do for work and what I play in my free time?",
      "Tell me what I play outside work and what I do for a living."])
      expect(await read(q),q).toEqual(["job","sport"]);
    for (const q of [profile,"What are my pastime and my occupation?","What are my job and hobby?",
      "What do I do for fun, and what do I do for a living?"])
      expect(await read(q),q).toEqual(["art","job"]);
  } finally {f.store.close();}
});

test("each role follows its own state changes and source withdrawals",async()=>{
  const f=companionFixture(),read=reader(f);
  try {
    const job=f.seed("early",at(1),"My day job is nursing.",claim("occupation","nursing"));
    const game=f.seed("cards",at(2),"I play bridge at the library.",claim("plays","bridge"));
    f.seed("current",at(3),"I now work as a librarian.",
      {...claim("occupation","librarian"),change:{type:"state_change",target_ids:[job.id]}});
    f.seed("board",at(4),"I now play chess at the community centre.",
      {...claim("plays","chess"),change:{type:"state_change",target_ids:[game.id]}});
    expect(await read(pair,1)).toEqual(["early"]);
    expect(await read(pair,2)).toEqual(["cards","early"]);
    expect(await read(pair,3)).toEqual(["cards","current"]);
    expect(await read(pair,4)).toEqual(["board","current"]);
    f.remove("cards");
    expect(await read(pair,2)).toEqual(["early"]);
    expect(await read()).toEqual(["board","current"]);
    f.remove("early");
    expect(await read(pair,2)).toEqual([]);
  } finally {f.store.close();}
});

test("an unclear or unsupported role cannot borrow evidence from the other",async()=>{
  const f=companionFixture(),read=reader(f);
  try {
    f.seed("paid",at(1),"I play bass professionally.",claim("plays","bass"));
    f.seed("role",at(2),"I am a poet in my story.",claim("works_as","poet"));
    f.seed("guess",at(3),"Pat thinks I work as a sailor.",claim("works_as","sailor"));
    f.seed("unrelated",at(4),"I play chess. My sister plays the violin.",claim("plays","violin"));
    f.seed("past",at(5),"I used to play tennis.",claim("plays","tennis"));
    f.seed("reported",at(6),"My cousin plays football.",claim("plays","football","Nora"));
    f.seed("club",at(6),"I am chair of my reading group.",claim("current_role","chair of my reading group"));
    expect(await read()).toEqual([]);
    f.seed("work",at(7),"My job is ceramics teacher.",claim("job_title","ceramics teacher"));
    expect(await read()).toEqual(["work"]);
    f.seed("music",at(8),"I play the viola in my quartet.",claim("plays_in_the_quartet","viola"));
    expect(await read()).toEqual(["music","work"]);
    f.seed("quote",at(8),"My sister says I play checkers.",claim("plays","checkers"));
    expect(await read("Can you sum up my profession and what I play in my free time?")).toEqual(["music","work"]);
    f.seed("game",at(9),"I play chess for fun.",claim("plays","chess"));
    expect(await read()).toEqual(["work"]);
    expect(await read(profile)).toEqual(["work"]);
    f.seed("job",at(10),"I work as a gardener.",claim("occupation","gardener"));
    expect(await read()).toEqual([]);
  } finally {f.store.close();}
});

test("an introduction stays within the same private owner boundary as a single fact",async()=>{
  const f=companionFixture(),read=reader(f);
  try {
    f.seed("work",at(1),"I work as a mechanic.",claim("works_as","mechanic"));
    f.seed("play",at(2),"I play chess at the library.",claim("plays","chess"));
    expect(await read()).toEqual(["play","work"]);
    for (const q of ["My screen is public. "+pair,"Translate this sentence. "+pair,
      pair+" Omit my job.","What do I do for work and what does my uncle play for fun?",
      "What do I want to do for work and what might I play in my spare time?"])
      expect(await read(q),q).toEqual([]);
    for (const options of [{thread_id:"fresh",conversation_scope:"thread"},
      {thread_id:"fresh",conversation_scope:"thread",unverified_speaker:true},{token_budget:0}])
      expect(await read(pair,14,options)).toEqual([]);
    f.event("guest","Hello!",at(10),{author_id:"guest"});
    expect(await read()).toEqual([]);
    expect(await read(pair,4,{thread_id:"fresh"})).toEqual([]);
  } finally {f.store.close();}
});

test("recent keyword matches cannot crowd both older roles out of a private introduction",async()=>{
  const f=companionFixture(),read=reader(f);
  try {
    f.seed("work",at(1),"I work as a restorer.",claim("works_as","restorer"));
    f.seed("play",at(2),"I play basketball for the Stars.",claim("plays_for_stars","basketball"));
    for (let i=1;i<=128;i++) {
      f.seed("sample-"+i,at(i+2),"I keep play materials number "+i+" for work in my spare time.",
        claim("play_materials_for_work_"+i,"in my spare time"));
    }
    for(const q of [pair,"Remind me of my occupation and what I play outside work.",
      "Can you sum up my profession and what I play in my free time?"])
      expect(await read(q,150),q).toEqual(["play","work"]);
    expect(await read(pair,150,{thread_id:"other",conversation_scope:"thread"})).toEqual([]);
    f.remove("play");
    expect(await read(pair,150)).toEqual(["work"]);
  } finally {f.store.close();}
});
