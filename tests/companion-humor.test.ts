import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

type Story=ReturnType<typeof companionFixture>;
const owner={thread_id:"today",unverified_speaker:false,companion_details:true,token_budget:160};
const replies=["Hello!","I won the race!"];
const read=(f:Story,q:string,extra={},day=85)=>f.recall(q,at(day),{...owner,...extra});
const guide=(p:Awaited<ReturnType<typeof read>>)=>atlasTurnInstructions(p as AtlasPacket);
const first="I was delighted by your joke about the purple trumpet.";
const second="I was glad when you joked about the yellow submarine.";
const hurt="I felt hurt when you joked about my singing. I put my book away.";
function say(f:Story,id:string,day:number,line:string,options={},claim={}) {
  const row=f.seed(id,at(day),line,claim,options);
  expect(companionEpisodeAllowed(row.decision,row.e),line).toBe(true);
}

test("two welcome reactions can change a hello and a cheer without changing emotions or revealing the jokes",async()=>{
  const f=companionFixture();
  try {
    const cold=await Promise.all(replies.map(q=>read(f,q)));
    say(f,"one",4,first);
    say(f,"two",40,second);
    for (const [i,q] of replies.entries()) {
      const p=await read(f,q), prior=cold[i].companion!, state=p.companion!;
      expect(state.response.humor_sources?.map(s=>s.event_id)).toEqual(["one","two"]);
      expect(state.response.greeting??state.response.celebration).toBe("playful");
      expect(guide(p)).toContain("playful");
      expect(state.relationship).toEqual(prior.relationship);
      expect(state.character).toEqual(prior.character);
      expect(state.emotions).toEqual(prior.emotions);
      expect(state.grounding).toEqual(prior.grounding);
      expect(state.response.preference).toBeUndefined();
      expect(state.recollections).toBeUndefined();
      expect(state.reflection).toBeNull();
      expect(p.agent_context+guide(p)).not.toMatch(/purple|yellow|trumpet|submarine|2026/);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(guide(await read(f,q,{token_budget:p.tokens_used}))).toBe(guide(p));
      for (const other of [await read(f,q,{token_budget:p.tokens_used-1}),await read(f,q,{},40),
          await read(f,q,{},221),await read(f,q,{recorded_at:at(-100)})]) {
        expect(other.companion?.response.humor_sources).toBeUndefined();
        expect(guide(other)+other.agent_context).not.toContain("playful");
      }
    }
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(guide(await read(f,replies[0]))).toContain("playful");
    f.remove("one");
    f.remove("two");
    for (const [i,q] of replies.entries()) expect((await read(f,q)).companion).toEqual(cold[i].companion);
  } finally {f.store.close();}
});

test("one hurt can suspend play despite unrelated joy until two fresh reactions support it",async()=>{
  const f=companionFixture();
  try {
    for (let i=0;i<6;i++) say(f,"outing"+i,2+i*5,"I'm excited about the hike number "+i+".");
    say(f,"one",8,first);
    say(f,"two",18,second);
    const check=async(playful:boolean,day=85)=>{
      for (const q of replies) {
        const p=await read(f,q,{},day);
        expect(guide(p).includes("playful"),q).toBe(playful);
        expect(p.agent_context!.includes("playful"),q).toBe(playful);
        expect(guide(p)+p.agent_context).not.toMatch(/singing|purple|submarine|hike|book/);
        if (!playful) expect(p.companion?.response.humor_sources?.map(s=>s.event_id)).toEqual(["hurt"]);
      }
    };
    await check(true);
    say(f,"hurt",34,hurt);
    await check(false);
    await check(true,30);
    say(f,"same-time",34,"I was happy when you joked about the kites.");
    say(f,"repeat",44,second);
    say(f,"fresh",56,"I was glad when you joked about the lemons.");
    await check(false);
    say(f,"again",64,"I was delighted by your joke about the oboe.");
    await check(true);
    f.remove("again");
    await check(false);
    f.remove("hurt");
    await check(true);
  } finally {f.store.close();}
});

test("a burst, echo, aside, qualification, self-praise or borrowed line cannot establish a style",async()=>{
  const f=companionFixture();
  try {
    say(f,"first",20,first);
    say(f,"same",20,second);
    say(f,"copy",24,second,{evidence_root_ids:["story:first"]});
    say(f,"echo",25,"I was glad when you joked about the purple trumpet.");
    say(f,"other",26,"I am delighted by your joke about the merry trumpet.",assistant);
    say(f,"aside",27,second+" I put my book away.");
    say(f,"elsewhere",28,"I was delighted by my friend's joke about the pond.");
    say(f,"faint",29,second,{},{confidence:0.4});
    say(f,"teasing",30,"I was glad when you teased me about my garden.");
    for (const q of replies) {
      const p=await read(f,q);
      expect(guide(p)+p.agent_context).not.toContain("playful");
      expect(p.companion?.response.humor_sources).toBeUndefined();
    }
  } finally {f.store.close();}
});

test("current limits, serious context, room, permission and work outrank earlier enjoyment",async()=>{
  const f=companionFixture(),empty=companionFixture();
  try {
    say(f,"one",4,first);
    say(f,"two",40,second);
    for (const q of replies) for (const opts of [{withhold_history:true},{reply_style:"task"},
        {reply_style:"listen"},{companion_details:false},{conversation_scope:"thread",thread_id:"home"},
        {unverified_speaker:true,conversation_scope:"thread",companion_details:false},
        {recent_context:[{role:"user",content:"Please don't joke today."}]}]) {
      const p=await read(f,q,opts),baseline=await read(empty,q,opts);
      expect(p.companion?.response.humor_sources).toBeUndefined();
      expect(p.agent_context).toBe(baseline.agent_context);
      expect(guide(p)).toBe(guide(baseline));
    }
    say(f,"limit",42,"Please stop using pet names with me.",{},{predicate:"support_preference"});
    for (const q of replies) {
      const p=await read(f,q);
      expect(p.companion?.response.preference?.style).toBe("no_pet_names");
      expect(guide(p)+p.agent_context).not.toContain("playful");
      expect(p.companion?.response.humor_sources).toBeUndefined();
    }
    f.remove("limit");
    for(let i=0;i<6;i++) say(f,"outing"+i,41+i*4,"I'm excited about the hike number "+i+".");
    for (const q of ["Hello! No jokes today.","Hello! Keep it serious.","I got the job! Please keep it quiet.",
        "I won the race! Just say okay.","Tell me a joke.","I need some help.","Calculate 9 times 12.",
        "Goodbye.","Do you care about me?","What happened at the library?"]) {
      const p=await read(f,q);
      expect(guide(p)+p.agent_context,q).not.toContain("playful");
      expect(p.companion?.response.humor_sources,q).toBeUndefined();
    }
    for (const line of ["I'm grieving.","You broke my trust."]) {
      const id=line.slice(0,3);
      say(f,id,84,line);
      for (const q of replies) expect(guide(await read(f,q))).not.toContain("playful");
      f.remove(id);
    }
  } finally {f.store.close();empty.store.close();}
});

test("an ambiguous response or a crowded search can suspend play without supplying a story",async()=>{
  const f=companionFixture();
  try {
    for (let i=0;i<6;i++) say(f,"outing"+i,2+i*5,"I'm excited about the hike number "+i+".");
    for (const [i,line] of ["I trust you. No more jokes please.","I hate it when you joke about me.",
        "I was angry when you joked about my height in front of the team.",
        "I wish you wouldn't tease me about the picnic.",
        "I felt hurt about that joke you made about my voice.",
        "I was glad when you stopped joking about my haircut."].entries()) {
      say(f,"pause"+i,38+i,line,{},{predicate:"personal_moment"});
      const p=await read(f,"Hello!");
      expect(p.companion?.response.greeting).toBe("warm");
      expect(p.companion?.response.humor_sources?.[0].event_id).toBe("pause"+i);
      f.remove("pause"+i);
    }
    for (const [i,line] of ["I was happy when you joked about the haircut until yesterday.",
        "I was happy you joked about my boots once.",
        "I felt ashamed after you made a cruel joke about my singing.",
        "I really wish you would quit joking about my handwriting.",
        "I felt humiliated by the joke you cracked about my old shoes."].entries()) {
      say(f,"limited"+i,44+i,line,{},{predicate:"personal_moment"});
      expect(guide(await read(f,"Hello!"))).not.toContain("playful");
      f.remove("limited"+i);
    }
    for (const [i,line] of ["I felt happy after I told you my joke about the picnic.",
        "I was glad you let me finish my joke."].entries()) {
      say(f,"own"+i,41+i,line,{},{predicate:"personal_moment"});
      expect(guide(await read(f,"Hello!"))).toContain("playful");
      f.remove("own"+i);
    }
    for (let i=0;i<25;i++) say(f,"event"+i,45+i,
      "I told a joke at family gathering number "+i+".",{},{predicate:"personal_moment"});
    for (const q of replies) {
      const p=await read(f,q);
      expect(guide(p)+p.agent_context).not.toMatch(/playful|family|gathering/);
      expect(p.companion?.response.humor_sources).toBeUndefined();
    }
    f.remove("event0");
    for (const q of replies) expect(guide(await read(f,q))).toContain("playful");
  } finally {f.store.close();}
});
