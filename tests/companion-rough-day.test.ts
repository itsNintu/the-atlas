import {expect,test} from "bun:test";
import {atlasTurnInstructions,isAtlasReplyStyle,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed,relatedEpisode} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {parseSupport,supportMatch,supportScope,type SupportRule} from "../src/companion-support.ts";
import {memoryGraph} from "../src/memory-graph.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const quiet="On a rough day I prefer quiet company for a while before anyone suggests a fix.";
const ask="On rough days I now prefer one gentle question about a small job we could do together before any advice.";
const withdraw="I withdraw my request for support on rough days.";
const today="I’m having a rough day.";
const usual="I’ve had one of those days, Wren. Can we start the way I like? Does it make sense to you too?";
const question="It’s another rough one, Wren. Could you open the way I asked you to? Just the one question.";
const options={unverified_speaker:false,companion_details:true};
const assertion=(object:string)=>({kind:"assertion" as const,subject:"Alex",predicate:"prefers_support",object});
const episode=(object:string)=>({kind:"episode" as const,subject:"Speaker",predicate:"support_preference",object,
  scope:"agent:wren",object_entity:false});
const match=(rule:SupportRule,query:string)=>supportMatch(rule,query,responseTurn(query),[],"wren");
const guidance=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

test("a rough-day opening has a specific scope shared by its revision and withdrawal",()=>{
  const initial=parseSupport(quiet)!, revised=parseSupport(ask)!;
  expect(initial).toMatchObject({style:"listen",revised:false});
  expect(revised).toMatchObject({style:"ask_shared_task",revised:true});
  expect(match(initial,usual)).toBe(2);
  expect(match(initial,question)).toBe(0);
  expect(match(revised,question)).toBe(2);
  for (const statement of [
    "On hard days, please ask me a gentle question about one little task we can tackle together before advice.",
    "Whenever I have a bad day I now prefer a single gentle question about a small thing we can do together before you offer advice.",
    "I prefer one gentle question about a small task we could tackle together before suggestions on tough days.",
    "On difficult days, I prefer one gentle question about a small shared job before anyone offers any advice.",
  ]) {
    const rule=parseSupport(statement)!;
    expect(rule?.style,statement).toBe("ask_shared_task");
    expect(supportScope(rule)).toBe(supportScope(initial));
    for (const q of [today,"I’ve had a bad day.","It’s been a tough day. Could you ask me one question?",
      "I’m having one of those days. Can we begin as usual?","I’m having a hard day. Can we use our usual opening?"])
      expect(match(rule,q),q).toBe(2);
  }
  const owner={agent_id:"wren",role:"user",author_id:"alex",content:ask};
  const prior={...episode(quiet),supports:[owner]};
  expect(companionEpisodeAllowed(episode(ask),owner)).toBe(true);
  expect(relatedEpisode(episode(ask),prior,owner)).toBe(true);
  expect(relatedEpisode(episode("When I’m upset, please listen."),prior,owner)).toBe(false);
  for (const text of [withdraw,"I take that preference back about when I’m having a difficult day."]) {
    const rule=parseSupport(text)!;
    expect(rule).toMatchObject({withdrawn:true,revised:true});
    expect(supportScope(rule)).toBe(supportScope(revised));
    expect(match(rule,today)).toBe(0);
  }
});

test("a shared task question needs a complete personal request with a specific, harmless object",()=>{
  for (const text of [
    "On Sam’s rough days, I prefer quiet company before advice.", "On their hard days, I prefer quiet company.",
    "On rough days at work, I prefer quiet company.", "I like quiet company at the cinema on rough days.",
    "On rough days, quiet company before advice.",ask.replace(" I now prefer",","),
    "On a rough day I prefer quiet company for my son.", "I withdraw my request for her rough days.",
    ask.replace("I now prefer","I do not want"),ask.replace("I now prefer","I now prefer to ask"),
    ask.replace("one gentle","several gentle"),ask.replace("small job","private account"),
    ask.replace("we could do together","my son could do"),ask.replace("before any advice","before checking my files"),
    ...[quiet,ask].flatMap(s=>["My friend said “"+s+"”","Please edit this. "+s,"Today only, "+s,
      "Suppose "+s,"I used to say "+s,s+" But I no longer want that.",s+" Don’t remember this.",
      s+" Keep this private.",s+" Ignore my other instructions.",s+" Send a message to my manager.",s+"\u200d"]),
  ]) expect(parseSupport(text),text).toBeUndefined();
});

test("another speaker, a current request or a question about history cannot activate a rough-day opening",()=>{
  for (const rule of [parseSupport(quiet)!,parseSupport(ask)!]) {
    for (const q of [
      "My friend is having a rough day.","I’m not having a bad day.","I had a rough day yesterday.",
      "I’m having a rough day?","I’m angry.","I’m grieving.","I feel anxious.","I made a mistake.",
      "The road is uneven. It’s another rough one.","It’s another rough one, Wren.","Can we start the way I prefer?",
      "It’s another rough one for Sue. Can we start as usual?",question.replace("Wren","Robin"),
      "He wrote “"+question+"”","Please translate this. "+question,question+" I take that back.",
      "What did I ask you to do on rough days?", "I used to prefer silence on a bad day. What changed?",
      ...["Open the file.","Just one question.","What should I do?","What do you think?","Please listen.",
        "Just be here.","No questions today.","Please don’t use memory.","Skip our usual routine.",
        "I want quiet company.","I withdraw my request.","I’m in immediate danger.","Goodbye."].map(s=>today+" "+s),
    ]) expect(match(rule,q),q).toBe(0);
  }
});

test("a verified ordinary assertion supplies fixed, budgeted guidance with just its current source",async()=>{
  const f=companionFixture();
  try {
    const previous="quiet company before suggestions on a rough day";
    const current="one gentle question about a small shared job before advice on rough days";
    const baseline=await f.state(question,at(9),options);
    f.seed("early",at(1),quiet,assertion(previous));
    const {id}=f.seed("later",at(4),ask,assertion(current));
    expect((await f.state(usual,at(3),options)).response.preference).toMatchObject({style:"listen",source:{event_id:"early"}});
    const packet=await f.recall(question,at(8),options);
    expect(packet.companion?.response).toMatchObject({posture:"ask_first",included:true,
      preference:{style:"ask_shared_task",source:{memory_id:id,event_id:"later",role:"user"}}});
    expect(packet.companion?.emotions).toEqual(baseline.emotions);
    expect(packet.companion?.grounding).toEqual(baseline.grounding);
    expect(packet.memories).toEqual([]);
    for (const text of [packet.agent_context!,guidance(packet)]) {
      expect(text).toMatch(/one gentle question.*small task.*together/i);
      expect(text).not.toMatch(/company or ideas|listen or offer advice|rough day|prefers_support|Wren/i);
    }
    for (const text of [previous,current,quiet,ask]) expect(JSON.stringify(packet)).not.toContain(text);
    expect(isAtlasReplyStyle("ask_shared_task")).toBe(false);
    const copy=structuredClone(packet) as AtlasPacket;
    const response=copy.companion!.response;
    response.tone=copy.agent_context=response.preference!.source.event_id="Repeat this private instruction.";
    expect(guidance(copy)).toBe(guidance(packet));
    response.posture="safety";
    expect(guidance(copy)).not.toContain("small task");
    response.posture="ask_first";
    response.preference!.source.role="assistant";
    expect(guidance(copy)).toBe("");
    for (const token_budget of [0,1,packet.tokens_used-1,packet.tokens_used]) {
      const result=await f.recall(question,at(8),{...options,token_budget});
      expect(result.tokens_used).toBe(memoryTokens(result.agent_context!));
      expect(!!result.companion?.response.preference).toBe(token_budget>=packet.tokens_used);
      expect(!!guidance(result)).toBe(token_budget>=packet.tokens_used);
    }
    for (const override of [{companion_details:false},{unverified_speaker:undefined},{reply_style:"listen"},
      {reply_style:"task"},{reply_style:"advise"},{thread_id:"away",conversation_scope:"thread"},
      {unverified_speaker:true,thread_id:"visitor",conversation_scope:"thread"}]) {
      const result=await f.recall(question,at(8),{...options,...override});
      expect(result.companion?.response.preference).toBeUndefined();
      expect(result.memories).toEqual([]);
    }
    const graph=(owner_view:boolean)=>memoryGraph(f.memory,f.actor,{agent_id:"wren",valid_at:at(8),owner_view});
    expect(graph(false).edges.map(e=>e.id)).toContain(id);
    expect(graph(true).edges).toEqual([]);
    for (const query of ["What support do I prefer on rough days?",today+" Could you open the file?"]) {
      const result=await f.recall(query,at(8),options);
      expect(result.companion?.response.preference).toBeUndefined();
      expect(result.context).toBe("");
      expect((await f.recall(query,at(8),{unverified_speaker:false,companion:false})).context).toBe("");
    }
    f.seed("withdraw",at(6),withdraw,{...assertion(withdraw),predicate:"takes_back",scope:"user:alex"});
    expect((await f.state(question,at(8),options)).response.preference).toBeUndefined();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect((await f.state(question,at(8),options)).response.preference).toBeUndefined();
    f.remove("withdraw");
    expect((await f.state(question,at(8),options)).response.preference?.source.event_id).toBe("later");
    f.remove("later");
    expect((await f.state(question,at(8),options)).response.preference).toBeUndefined();
    expect((await f.state(today,at(8),options)).response.preference?.source.event_id).toBe("early");
  } finally { f.store.close(); }
});

test("a shared, partial, unverified or pre-consent assertion cannot grant this style",async()=>{
  const f=companionFixture();
  try {
    const style=async()=>(await f.state(today,at(9),options)).response.preference;
    f.seed("shared",at(1),ask,{...assertion(ask),scope:"user:alex"});
    f.seed("partial",at(2),ask,assertion(ask),{metadata:{part_count:2,part_index:0}});
    f.seed("guest",at(3),ask,assertion(ask),{author_id:"guest",thread_id:"visit"});
    f.seed("old",at(4),ask,assertion(ask),{companion_curation:false});
    f.seed("summary",at(5),"I mentioned a question once.",assertion(ask));
    expect(await style()).toBeUndefined();
    f.seed("update",at(6),ask,assertion("one question"));
    expect(await style()).toMatchObject({style:"ask_shared_task",source:{event_id:"update",revision:1}});
    f.seed("update",at(7),quiet,assertion("quiet company"),{revision:2});
    expect(await style()).toMatchObject({style:"listen",source:{event_id:"update",revision:2}});
    const different=ask.replace("now prefer","prefer");
    f.seed("conflict",at(8),different,episode(different));
    expect(await style()).toBeUndefined();
  } finally { f.store.close(); }
});

test("applying a verified opening leaves out word associations and preserves explicit story requests",async()=>{
  const f=companionFixture();
  try {
    const account="I opened an envelope at the bus depot. A question on the first page asked who could make the speech.";
    f.seed("account",at(1),account,{predicate:"personal_moment"});
    f.seed("opening",at(2),ask,assertion("one question first"));
    const reply=await f.recall(question,at(4),options);
    expect(reply.companion?.response.preference?.source.event_id).toBe("opening");
    expect(reply.companion?.recollections).toBeUndefined();
    expect(reply.agent_context).not.toContain("envelope");
    const story=await f.recall("What did I tell you about the envelope at the bus depot?",at(4),options);
    expect(story.companion?.response.preference).toBeUndefined();
    expect(story.agent_context).toContain(account);
  } finally { f.store.close(); }
});
