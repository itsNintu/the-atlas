import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport,type SupportStyle} from "../src/companion-support.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const ask={
  advise:"When I'm sad, please give me advice.",
  ask_first:"When I'm sad, please ask me before giving advice.",
  brief:"When I'm stressed, please keep your replies short.",
  brief_gentle:"When I'm nervous, be brief and gentle.",
  candid:"When you review my drawings, be direct.",
  celebrate:"Whenever I share good news, celebrate with me.",
  encourage:"Whenever I am lonely, give me a pep talk.",
  gentle:"When I'm sad, be gentle.",
  hint:"Whenever I need help with a crossword, give me a hint.",
  listen:"When I feel lonely, just listen.",
  no_jokes:"When I'm embarrassed, avoid jokes.",
  no_pet_names:"When I'm nervous, avoid nicknames.",
  plain:"When you explain engines, speak plainly.",
  praise_first:"When you review my essays, start with a compliment.",
  restrained:"Whenever I share good news, keep it understated.",
  solution:"When I need help with a puzzle, give me the answer.",
  five_minute_task:"When I can't get started, suggest one five-minute task.",
} satisfies Partial<Record<SupportStyle,string>>;

const both=(a:string,b:string)=>[a+" "+b,b+" "+a];

test("an objection still names the requested response through modifiers and an account of where it happens",()=>{
  for (const [style,object] of [
    ["advise","your suggestions"],["advise","receiving pointers"],["encourage","your little pep talks"],
    ["advise","repeated practical advice"],["advise","receiving unwanted advice"],["hint","repeated hints"],
    ["gentle","gentle feedback"],["celebrate","big reactions"],["brief_gentle","your gentle responses"],
    ["gentle","gentle criticism"],["candid","your blunt feedback"],["candid","honest opinions"],
    ["solution","receiving complete answers"],["solution","the solution"],["brief","short messages"],
    ["hint","small clues"],["brief","very short replies"],["brief_gentle","concise explanations"],
    ["plain","plain English"],["plain","simple explanations"],["praise_first","compliments"],
  ] as const) {
    expect(parseSupport(ask[style])?.style).toBe(style);
    for (const reason of ["I find "+object+" overwhelming.","I get enough "+object+" on the job.","I struggle with "+object+"."])
      for (const text of both(reason,ask[style])) expect(parseSupport(text),text).toBeUndefined();
  }
});

test("struggling to accept a response differs from struggling to give one",()=>{
  for (const reason of ["I find it hard to accept advice.","I find it difficult to receive practical tips.",
      "I get enough unsolicited practical suggestions in class."])
    for (const text of both(reason,ask.advise)) expect(parseSupport(text),text).toBeUndefined();
  for (const reason of ["I find it hard to give advice.","I find giving practical advice difficult.",
      "I struggle with offering suggestions.", "I miss having practical advice."])
    for (const text of both(reason,ask.advise)) expect(parseSupport(text),text).toEqual(parseSupport(ask.advise));
  for (const reason of ["I struggle with finding the answer.","I find it hard to work out the solution."])
    for (const text of both(reason,ask.solution)) expect(parseSupport(text),text).toEqual(parseSupport(ask.solution));
});

test("a response and its impact on the speaker can explain a compatible request in either sentence order",()=>{
  for(const [style,reason] of [
    ["restrained","Loud cheers make me feel really self-conscious."],
    ["listen","Suggestions usually make me uneasy."],
    ["ask_first","Unsolicited tips can make me a little uncomfortable."],
    ["no_jokes","Teasing bothers me."],
    ["no_pet_names","Even a nickname can make me feel awkward."],
    ["no_pet_names","A pet name rubs me the wrong way."],
    ["brief","Lengthy responses confuse me."],
    ["plain","The terminology in my manual throws me off."],
    ["plain","I'm still getting used to the technical vocabulary."],
    ["hint","I like to work out the remaining answers myself."],
    ["hint","I find it easier to focus when I get a small clue."],
    ["advise","I do better when I have a practical suggestion."],
    ["no_jokes","I need some time before I can see the funny side."],
  ] as const) {
    const rule=parseSupport(ask[style]);
    expect(rule?.style).toBe(style);
    for (const text of both(reason,ask[style])) expect(parseSupport(text),text).toEqual(rule);
  }
});

test("a benefit referring back to a request cannot introduce a rule, change its action or supply a reason for a different one",()=>{
  for (const [style,reason,other] of [
    ["advise","That usually helps me get started.","listen"],
    ["five_minute_task","This is often enough to get me going.","gentle"],
    ["praise_first","I can handle the criticism more easily that way.","gentle"],
    ["praise_first","That makes it easier for me to take in the suggestions.","advise"],
    ["no_pet_names","They sound awkward to me.","encourage"],
    ["encourage","Those pep talks really help me.","listen"],
    ["plain","It helps me follow along.","no_jokes"],
    ["plain","That's how I understand it.","no_jokes"],
    ["ask_first","Sometimes I have a plan already.","advise"],
  ] as const) {
    const rule=parseSupport(ask[style]);
    expect(rule?.style).toBe(style);
    expect(parseSupport(ask[style]+" "+reason),reason).toEqual(rule);
    for (const text of [reason,reason+" "+ask[style],ask[other]+" "+reason,
        ask[style]+" "+reason.replace(/\.$/," only if I ask."),ask[style]+" "+reason+" I take it back."])
      expect(parseSupport(text),text).toBeUndefined();
  }
});

test("explaining the benefit of getting started cannot change the duration, task count or speaker",()=>{
  const base=ask.five_minute_task;
  const rule=parseSupport(base);
  expect(rule?.style).toBe("five_minute_task");
  for(const reason of ["I can keep going once I've started.", "It's much easier after I've opened my workbook.",
    "It gets easier once I begin.", "I find it easier to carry on after I take the first step."]) {
    for(const text of both(reason,base)) {
      expect(parseSupport(text),text).toEqual(rule);
      for (const other of ["two five-minute tasks","one four-minute task","a five-minute plan","a brief step"])
        expect(parseSupport(text.replace("one five-minute task",other)),other).toBeUndefined();
    }
  }
  for(const reason of ["It gets easier once I have an hour.", "It gets easier once you've opened my workbook.",
      "It gets easier once I've started the game instead.", "I can keep going once I've asked you to set a timer.",
      "I can keep going once you've started.", "It's easier once I've opened the door for my sister.",
      "I can keep going once I've started, but I want to start on my own.", "It's easier once I've opened the book on Tuesdays.",
      "I can keep going only if you stay.", "Five minutes is too long.", "That gives me ten minutes to get going."])
    for (const text of both(reason,base)) expect(parseSupport(text),text).toBeUndefined();
});

test("getting used to new words cannot retire a competing request about an explanation",async()=>{
  const f=companionFixture();
  try {
    const read=async()=>(await f.state("Why do engines run hot?",at(6),{companion_details:true,unverified_speaker:false}))
      .response.preference?.source.event_id;
    const add=(id:string,day:number,content:string)=>f.seed(id,at(day),content,{predicate:"support_preference"});
    add("old",1,"Whenever you explain engines, be brief.");
    expect(await read()).toBe("old");
    const next=ask.plain+" I'm getting used to the new terminology.";
    add("other",2,next);
    expect(await read()).toBeUndefined();
    add("change",3,"Going forward, "+next);
    expect(await read()).toBe("change");
    f.remove("change");
    expect(await read()).toBeUndefined();
    f.remove("other");
    expect(await read()).toBe("old");
  } finally { f.store.close(); }
});

test("neither adverse reactions nor positive effects permit hidden changes of speaker, source or intent",()=>{
  for (const [style,reason] of [
    ["advise","Your advice makes me uneasy."],["celebrate","Cheers make me feel awkward."],
    ["restrained","Small reactions make me nervous."],["restrained","I find understated replies difficult."],
    ["listen","Unsolicited tips make my sister uncomfortable."],["no_pet_names","A nickname makes him feel odd."],
    ["no_jokes","Jokes make me feel at ease."],["brief","Lengthy responses confuse me unless I'm rested."],
    ["listen","I do better when I give advice."],["advise","I do better when I have a hint."],
    ["advise","I do better when I get advice for my cousin."],["advise","I do better when I receive advice in private."],
    ["ask_first","Sometimes I've already got a solution so don't ask then."],
    ["plain","The terms in my manual that you should skip confuse me."],["plain","The only words in my example confuse me."],
    ["plain","The technical terms confuse me so use pictures."],["plain","The names in the book confuse me. That was her note."],
    ["gentle","Be careful because your replies make me feel uncomfortable."],["hint","I like to finish it for him."],
    ["hint","I like to finish the puzzle myself if I have time."],["listen","That helps me give advice."],
    ["no_pet_names","They sound awkward to me but honey is fine."],["brief","Use this in my message. Long replies bother me."],
  ] as const) for (const text of both(reason,ask[style])) expect(parseSupport(text),text).toBeUndefined();
});

test("a recurring reference back to a personal difficulty keeps the condition, citation and privacy of the whole statement",async()=>{
  const first="Long responses are difficult to follow when I feel lonely.";
  const next="Please be brief every time that happens.";
  const content=first+" "+next;
  const rule=parseSupport(content);
  expect(rule).toEqual(parseSupport("When I feel lonely, please be brief."));
  for (const text of [first,next,first+" Please be brief.",first+" Please be brief if that happens again.",
      first+" Please be gentle every time that happens.",first+" Please be brief whenever that happens after work.",
      first+" Let me give you an example. "+next,first+" No recording. "+next,
      first.replace("I feel","my mother feels")+" "+next,
      first.replace("I feel","I once felt")+" "+next,first.replace("lonely","lonely or tired")+" "+next,
      first.replace("I feel lonely","I get feedback")+" "+next,first.replace("I feel lonely","I'm explaining")+" "+next])
    expect(parseSupport(text),text).toBeUndefined();
  const f=companionFixture();
  try {
    const {decision,e}=f.seed("reason",at(1),content,{predicate:"support_preference"});
    expect(companionEpisodeAllowed(decision,e)).toBeTrue();
    for (const object of [first,next]) expect(companionEpisodeAllowed({...decision,object},e)).toBeFalse();
    const read=(q="I feel lonely.",opts={})=>f.recall(q,at(6),{companion_details:true,unverified_speaker:false,token_budget:220,...opts});
    const p=await read();
    expect(p.companion?.response.preference).toMatchObject({style:"brief",source:{event_id:"reason"}});
    expect(p.agent_context+atlasTurnInstructions(p as AtlasPacket)).not.toContain("difficult to follow");
    expect((await read("I feel worried.")).companion?.response.preference).toBeUndefined();
    for (const opts of [{withhold_history:true},{companion_details:false},{unverified_speaker:true,conversation_scope:"thread"}])
      expect((await read(undefined,opts)).companion?.response.preference).toBeUndefined();
    f.seed("withdraw",at(2),"I withdraw my request for when I feel lonely.",{predicate:"support_preference"});
    expect((await read()).companion?.response.preference).toBeUndefined();
    f.remove("withdraw");
    expect((await read()).companion?.response.preference?.style).toBe("brief");
    f.remove("reason");
    expect((await read()).companion?.response.preference).toBeUndefined();
  } finally { f.store.close(); }
});
