import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const hearing="Why did I feel so nervous about my violin audition?";
const recital="I felt nervous about my violin audition because the hall had no rehearsal room.";
const visit="Why did I feel so bad about getting back into the studio after choir practice?";
const visitAnswer="I locked myself out of the studio after choir practice. The caretaker came over and I felt terrible about disturbing her.";
const scene="I got back into the studio after choir practice because the caretaker had a key.";
const sameScene="I felt bad about getting back into the studio after choir practice.";

test("the owner's feeling and its reason must both refer to this occasion",()=>{
  for (const ordinary of [false,true]) {
    for (const [q,answer] of [
      [hearing,recital],
      [hearing,"I was really nervous about my violin audition. It was because my bow was damaged."],
      ["Why was I upset about the broken vase?","Because it belonged to my grandfather, I was upset about the broken vase."],
      ["Why did I feel proud about finishing my drawing?","I felt proud about finishing my drawing because I had taught myself perspective."],
      [visit,visitAnswer],
      [visit,"I felt awful about getting back into the studio after choir practice because I had to call the director."],
    ]) expect(passageRelevant(q,answer,ordinary),answer).toBeTrue();
    for (const s of [
      "I attended my violin audition because the hall had a rehearsal room.",
      "My sister felt nervous about my violin audition because it was in the city.",
      "I felt excited about my violin audition because my teacher was there.",
      "I felt nervous about my piano audition because my teacher was there.",
      "I felt nervous about my violin audition.",
      "I felt nervous about my violin audition because of it.",
      "I felt nervous about my violin audition because of what happened.",
      "I felt nervous about my violin audition because of what caused it.",
      "I felt nervous about my violin audition because I guess I was tired.",
      "I felt nervous about my violin audition because I am not certain.",
      "I felt nervous about my violin audition because I felt nervous.",
      "I felt nervous about my violin audition because of my violin audition.",
      "I felt nervous about my violin audition because I can't remember.",
      "I felt nervous about my violin audition because of nothing.",
      "I felt nervous about my violin audition for some reason.",
      "I felt nervous about my violin audition and I left because the bus came.",
      "I felt nervous about my violin audition. I was tired because the bus was late.",
      "I felt nervous about my violin audition. I do not know why.",
      "I never felt nervous about my violin audition because I was prepared.",
      "I thought I felt nervous about my violin audition because I was tired.",
      "My friend said I felt nervous about my violin audition because it was getting late.",
      "We felt nervous about my violin audition because the hall was empty.",
      "“"+recital+"”",recital+" I made that up.",recital+" I was wrong.",
    ]) expect(passageRelevant(hearing,s,ordinary),s).toBeFalse();
    for (const s of [
      scene,sameScene,
      visitAnswer.replace("after","before"),visitAnswer.replace(" after choir practice",""),
      visitAnswer.replace("the studio","the studio lobby"),visitAnswer.replace("the studio","my flat"),
      visitAnswer.replace("myself","my friend"),visitAnswer.replace("I locked","I almost locked"),
      visitAnswer.replace("I felt","Jo felt"),visitAnswer.replace("terrible","relieved"),
      visitAnswer.replace("disturbing her","missing the train"),
      visitAnswer.replace("came over","came over the next day"),
      visitAnswer.replace("The caretaker","The caretaker and my brother"),
      visitAnswer.replace("The caretaker","She"),
      visitAnswer.replace("The caretaker","My neighbors"),
      visitAnswer.replace("The caretaker","The bus"),
      visitAnswer.replace("came over","came over in his uniform"),
      visitAnswer.replace("The caretaker came over and ",""),
      visitAnswer+" I was mistaken.",
    ]) expect(passageRelevant(visit,s,ordinary),s).toBeFalse();
  }
});

test("a completed action can link the owner's own reaction, including the time and exact item",async()=>{
  for (const [question,account] of [
    ["Why did I feel guilty about missing the train?",
      "I missed the train and felt guilty because my friend waited an hour."],
    ["Why did I feel so awful about breaking the piano key before class?",
      "I broke the piano key before class. The technician arrived and I felt awful about bothering him."],
    ["Why did I feel upset about damaging my camera after lunch?",
      "When I damaged my camera after lunch, I felt upset because it was my graduation present."],
    ["Why was I upset about the broken vase?",
      "Because it belonged to my grandfather, I was upset about the broken vase."],
    ["Why did I feel bad about getting back into my place before dinner?",
      "I locked myself out of my flat before dinner. The landlord came by in his coat and I felt terrible about calling him."],
    ["Why did I feel bad about getting back into our home after supper?",
      "I got locked out of our house after supper. The guard arrived and I felt bad about interrupting them."],
  ]) {
    const [row]=await runStory("feeling-about-an-action",async({add,ask})=>{
      await add("report",3,account,{predicate:"personal_moment"});
      await ask("check",question,"");
    });
    expect(row.skipped_sources,account).toEqual([]);
    expect(row.packed_sources,account).toEqual(["report"]);
    expect(row.agent_context).toContain(account);
  }
  for (const text of [
    "I missed the train because I overslept and felt guilty.",
    "I missed the train and Jo felt guilty because my friend waited an hour.",
    "Jo missed the train and I felt guilty because my friend waited an hour.",
    "I missed the train station and I felt guilty because my friend waited an hour.",
    "I almost missed the train and I felt guilty because my friend waited an hour.",
    "I missing the train and I felt guilty because my friend waited an hour.",
    "I missed the train and I felt guilty about missing the bus because it was expensive.",
  ]) expect(passageRelevant("Why did I feel guilty about missing the train?",text),text).toBeFalse();
  expect(passageRelevant("Why did I feel terrible about leaving my brother?",
    "I left my brother. The caretaker came over and I felt terrible about disturbing him.")).toBeFalse();
});

test("a denial naming the home takes precedence over an earlier report of the lockout",async()=>{
  const q="Why did I feel bad about getting back into my place before dinner?";
  const rows=await runStory("return-home",async({add,ask,forget})=>{
    const tell=(key:string,age:number,text:string)=>add(key,age,text,{predicate:"personal_moment"});
    await tell("report",5,"I was locked out of my house before dinner. The guard came by and I felt terrible about bothering him.");
    await tell("elsewhere",4,"I never felt bad about getting back into the garage before dinner.");
    await ask("known",q,"");
    await tell("denied",3,"I did not feel bad about getting back into my house before dinner.");
    await ask("withdrawn",q,"");
    await forget("denied");
    await ask("restored",q,"");
    await tell("conflict",2,"I felt awful about getting back into my house before dinner because I had to break a window.");
    await ask("unresolved",q,"");
  });
  for (const row of rows) expect(row.skipped_sources).toEqual([]);
  expect(rows.map(row=>row.packed_sources)).toEqual([["report"],[],["report"],[]]);
});

test("a lexical match on the setting cannot take the place of a lost reason",async()=>{
  for (const first of [false,true]) {
    const offered:string[]=[];
    const rows=await runStory("about-an-event",async({add,ask,forget})=>{
      const tell=(key:string,age:number,s:string)=>add(key,age,s,{predicate:"personal_moment"});
      const check=(key:string)=>ask(key,visit,"Their reason if known.");
      if (first) await tell("answer",7,visitAnswer);
      await tell("entry",4,scene);
      await tell("feeling",3,sameScene);
      await tell("earlier",9,visitAnswer.replace("after","before"));
      if (!first) {
        await check("missing");
        await tell("answer",7,visitAnswer);
      }
      await check("live");
      await forget("answer");
      await check("deleted");
    },false,undefined,first?undefined:{enabled:()=>true,async score({texts}){
      offered.push(...texts);
      return texts.map(()=>90);
    }});
    expect(offered).toEqual([]);
    for (const row of rows) {
      expect(row.skipped_sources).toEqual([]);
      expect(row.packed_sources,row.label).toEqual(row.label==="live"?["answer"]:[]);
      if (row.label==="live") {
        expect(row.agent_context).toContain(visitAnswer);
        expect(row.turn_instructions).toContain("Let the user decide whether any connection fits.");
      } else expect(row.agent_context).toBe("");
    }
  }
});

test("a later denial, competing reason, edit or missing audience permission withholds a reason",async()=>{
  const f=companionFixture();
  const put=(key:string,day:number,text:string,options={})=>{
    const {decision,e}=f.seed(key,at(day),text,{predicate:"personal_moment"},options);
    expect(companionEpisodeAllowed(decision,e),text).toBeTrue();
  };
  const read=async(expected?:string,extra={})=>{
    const packet=await f.recall(hearing,at(20),{
      unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220,...extra,
    });
    expect(packet.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(expected?[expected]:[]);
    if (expected) expect(packet.agent_context).toContain(recital);
    else expect(packet.agent_context).not.toContain(recital);
    expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
  };
  const denial="I never felt nervous about my violin audition.";
  try {
    put("account",3,recital);
    put("old",1,denial);
    put("unrelated",6,denial.replace("violin","piano"));
    await read("account");
    for (const options of [{withhold_history:true},{companion_details:false},{token_budget:5},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"}]) await read(undefined,options);
    put("competing",4,recital.replace("the hall had no rehearsal room","I had a broken string"));
    await read();
    f.remove("competing");
    put("withdrawn",3,denial);
    await read();
    put("retold",5,recital);
    await read("retold");
    f.remove("retold");
    await read();
    f.remove("withdrawn");
    await read("account");
    put("retracted",7,recital+" I was mistaken.");
    await read();
    f.remove("retracted");
    await read("account");
    f.event("account","I felt calm about my violin audition.",at(8),{revision:2});
    await read();
  } finally { f.store.close(); }
});

test("only complete independent reports can support a cause, within the current grants and window",async()=>{
  const options={unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220};
  for (const source of [
    assistant,{evidence_root_ids:["external","other"]},{thread_id:"different",evidence_root_ids:["story:root"]},
    {metadata:{atlas_partial_statement:true}},
  ]) {
    const f=companionFixture();
    try {
      f.seed("root",at(1),"This is an unrelated event.");
      f.seed("test",at(3),recital,{predicate:"personal_moment"},source);
      const p=await f.recall(hearing,at(20),options);
      expect(p.companion?.recollections,JSON.stringify(source)).toBeUndefined();
      expect(p.agent_context).not.toContain(recital);
    } finally { f.store.close(); }
  }
  const f=companionFixture();
  try {
    const story={predicate:"personal_moment"};
    f.seed("one",at(1),recital,story);
    for (let i=0;i<23;i++) f.seed("extra"+i,at(i+2),"I mentioned my violin audition on day "+i+".",story);
    const read=()=>f.recall(hearing,at(25),options);
    expect((await read()).agent_context).toContain(recital);
    f.seed("one-more",at(25),"I mentioned my violin audition again.",story);
    expect((await read()).agent_context).not.toContain(recital);
    f.remove("one-more");
    expect((await read()).agent_context).toContain(recital);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(read()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally { f.store.close(); }
});

test("a general residence cannot identify one of two homes in the same circumstances",async()=>{
  const q="Why did I feel bad about getting back into my place before dinner?";
  const specific=q.replace("my place","my house");
  const f=companionFixture();
  const tell=(id:string,day:number,text:string)=>{
    const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e),text).toBeTrue();
  };
  const read=async(question:string)=> (await f.recall(question,at(12),{
    unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220,
  })).companion?.recollections?.map(r=>r.source.event_id)??[];
  try {
    tell("report",3,"I locked myself out of my house before dinner. The guard came by and I felt awful about disturbing him.");
    tell("earlier",1,"I locked myself out of my flat before lunch. I used the spare key.");
    tell("other",2,"I locked myself out of the garage before dinner.");
    expect(await read(q)).toEqual(["report"]);
    expect(await read(q.replace("my place","my flat"))).toEqual([]);
    for(const [i,text] of [
      "I locked myself out of my flat before dinner. I used the spare key.",
      "I got back into my apartment before dinner because I found the key.",
      "I felt bad about getting back into my apartment before dinner.",
    ].entries()) {
      tell("another"+i,4,text);
      expect(await read(q),text).toEqual([]);
      expect(await read(specific),text).toEqual(["report"]);
      f.remove("another"+i);
      expect(await read(q)).toEqual(["report"]);
    }
    tell("other-home",5,"I never got locked out of my flat before dinner.");
    expect(await read(specific)).toEqual(["report"]);
    for(const [i,text] of [
      "I was never locked out of my house before dinner.",
      "I never got locked out of my house before dinner.",
      "I never felt bad about getting back into my place.",
    ].entries()) {
      tell("denial"+i,6,text);
      expect(await read(specific),text).toEqual([]);
      f.remove("denial"+i);
      expect(await read(specific),text).toEqual(["report"]);
    }
    tell("withdrawn",7,"I never felt bad about getting back into my place before dinner.");
    expect(await read(specific)).toEqual([]);
    expect(await read(q)).toEqual([]);
    tell("new",8,"I felt bad about getting back into my flat before dinner because I had to break a window.");
    expect(await read(q)).toEqual(["new"]);
    expect(await read(specific)).toEqual([]);
    tell("lockout",9,"I never got locked out of my flat before dinner.");
    expect(await read(q)).toEqual(["new"]);
  } finally { f.store.close() }
});

test("the owner can retract a feeling without repeating the reason",async()=>{
  const f=companionFixture();
  const tell=(id:string,day:number,text:string)=>{
    const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e),text).toBeTrue();
  };
  const read=async()=> (await f.recall(hearing,at(12),{
    unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220,
  })).companion?.recollections?.map(r=>r.source.event_id)??[];
  try {
    tell("report",2,recital);
    tell("other",3,"I wasn't feeling nervous about my piano audition.");
    expect(await read()).toEqual(["report"]);
    for (const [i,text] of [
      "I was not feeling nervous about my violin audition.",
      "I wasn't feeling nervous about my violin audition.",
      "Actually, I never felt nervous about my violin audition.",
      "I was nervous about my violin audition. I was mistaken.",
      recital+" I'm joking.",
    ].entries()) {
      tell("veto"+i,4,text);
      expect(await read(),text).toEqual([]);
      f.remove("veto"+i);
      expect(await read()).toEqual(["report"]);
    }
  } finally { f.store.close() }
});
