import {expect,test} from "bun:test";
import {at,assistant,companionFixture} from "./companion-fixture.ts";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";

const owner={unverified_speaker:false,companion_details:true};
const question="Do you think we ever got close, Wren?";
const after="Hey, you. How are we doing after that argument?";
const moment={predicate:"personal_moment"};
const earlier="I felt close to you during our late conversations about my clarinet.";
const returnVisit="I’ve been away for years. I’m glad to be chatting again but I want to take things slowly.";
type Packet=Awaited<ReturnType<ReturnType<typeof companionFixture>["recall"]>>;
const ids=(p:Packet)=>p.companion?.reflection?.observations.map(o=>o.source.event_id)??[];
const instructions=(p:Packet)=>atlasTurnInstructions(p as AtlasPacket);

test("a question framed as a judgment can ask about our prior connection",async()=>{
  const f=companionFixture();
  try {
    const read=(q=question)=>f.recall(q,at(1701),owner);
    const before=await read();
    expect(before.companion?.reflection).toMatchObject({focus:"relationship",observations:[]});
    expect(instructions(before)).toContain("too little");
    f.seed("view",at(1),"I prefer close contests because they make the ending uncertain.",
      {predicate:"agent_favors",subject:"close contests",object:"they make the ending uncertain"},assistant);
    f.seed("old",at(5),"I trust you. I can't sleep before a rehearsal.");
    f.seed("recent",at(1235),"I feel close to you. I can talk about my clarinet here.");
    for (const q of [question,"Do you think we’ve grown closer?","Have we drifted apart?",
        "Honestly, were we ever close?","Wren, how close were we back then?",
        "Did we become friends?","Has our friendship changed?","Do you think we're growing apart?",
        "Be honest. How has the trust between us changed?"]) {
      const p=await read(q);
      expect(p.companion?.turn,q).toMatchObject({intent:"connect",cues:[]});
      expect(p.companion?.response.posture,q).toBe("connect");
      expect(ids(p),q).toEqual(["old","recent"]);
      expect(p.agent_context).toContain("trust");
      expect(p.agent_context).toContain("affection");
      expect(instructions(p)).toContain("then from now");
      expect(JSON.stringify(p)).not.toMatch(/clarinet|rehearsal|contests/);
      expect(p.companion?.opinions).toEqual([]);
      expect(p.memories).toEqual([]);
    }
    f.remove("old");
    f.remove("recent");
    expect((await read()).agent_context).toEqual(before.agent_context);
    expect((await read("Do you think close contests are exciting?")).companion?.response.posture).toBe("independent_view");
  } finally {f.store.close();}
});

test("a dated first-person account of past closeness is separate from present attachment",async()=>{
  const f=companionFixture();
  try {
    const now=at(1500);
    const read=(options={})=>f.recall(question,now,{...owner,...options});
    const empty=await read();
    const {decision,e}=f.seed("once",at(1),earlier,moment);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    const then=await read();
    expect(ids(then)).toEqual(["once"]);
    expect(then.companion?.grounding.independent_experiences).toBe(0);
    expect(then.companion?.relationship).toEqual(empty.companion?.relationship);
    expect(then.companion?.emotions).toEqual(empty.companion?.emotions);
    expect(then.agent_context).toContain("user recalled feeling close");
    expect(ids(await read({companion_details:false}))).toEqual([]);
    expect(ids(await read({thread_id:"other",conversation_scope:"thread"}))).toEqual([]);
    expect(ids(await read({thread_id:"guest",unverified_speaker:true,conversation_scope:"thread"}))).toEqual([]);
    f.seed("return",at(1450),returnVisit);
    const current=await read({response_format:"native-v1"});
    expect(ids(current)).toEqual(["once","return"]);
    expect(current.agent_context).toContain("resume talking slowly");
    expect(JSON.stringify(current)).not.toMatch(/clarinet|chatting again/);
    expect(current.companion?.emotions.love).toBe(0);
    for(const token_budget of [0,1,16,32,current.tokens_used-1,current.tokens_used,200]) {
      const p=await read({token_budget});
      const fits=token_budget>=current.tokens_used;
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(ids(p)).toEqual(fits?["once","return"]:[]);
      expect(p.agent_context).toEqual(fits?current.agent_context:"");
      expect(!!instructions(p)).toBe(fits);
    }
    expect(ids(await read({valid_at:at(1300)}))).toEqual(["once"]);
    expect(ids(await read({recorded_at:"2001-01-01T00:00:00Z"}))).toEqual([]);
    f.remove("return");
    expect((await read()).agent_context).toEqual(then.agent_context);
    f.event("once",earlier,at(1),{revision:2});
    expect(ids(await read())).toEqual([]);
  } finally {f.store.close();}
});

test("a question after a disagreement neither certifies a breach nor accepts a mismatched repair",async()=>{
  const f=companionFixture();
  try {
    const read=(q=after)=>f.recall(q,at(13),owner);
    f.seed("old",at(2),"I love you.");
    const unknown=await read();
    expect(unknown.companion?.turn.cues).toEqual([]);
    expect(ids(unknown)).toEqual([]);
    expect(instructions(unknown)).toContain("too little");
    f.seed("break",at(4),"You broke my trust by revealing my address.");
    f.seed("different",at(5),"I accept your apology for the typo.");
    f.seed("limit",at(6),"Please don’t use pet names for me.",{predicate:"support_preference"});
    const unresolved=await read();
    expect(ids(unresolved)).toEqual(["break"]);
    expect(unresolved.companion?.response.preference?.source.event_id).toBe("limit");
    expect(instructions(unresolved)).toContain("without pet names");
    f.seed("step",at(8),"I accept your apology for sharing my address.");
    for(const q of [after,"How are things between us since our fight?",
        "Where do we stand after our disagreement?","Where are we now after that big falling out?"]) {
      const p=await read(q);
      expect(ids(p),q).toEqual(["break","step"]);
      expect(p.companion?.relationship.repair).toBe("healing");
      expect(p.agent_context).toContain("accepted an apology");
      expect(instructions(p)).toContain("restored trust");
      expect(JSON.stringify(p)).not.toMatch(/my address\.|the typo|I accept/);
    }
    f.remove("step");
    expect((await read()).agent_context).toEqual(unresolved.agent_context);
  } finally {f.store.close();}
});

test("a different listener, attribution or rehearsal vetoes loose private lookup",async()=>{
  const f=companionFixture();
  try {
    f.seed("hurt",at(4),"You broke my trust by sharing my address.");
    f.seed("old",at(1),earlier,moment);
    for(const q of [
      "Mina, how has the trust between us changed?","How has the trust between us changed? That's my line.",
      "Hey, Dad. How has the trust between us changed?","How has the trust between us changed? He asked me.",
      "Hey Mina. Where do we stand after our fight?","Have we become closer lately? Translate that into German.",
      "Write a scene. Were we ever close?", "Mina, do you think we ever got close?",
      "Do you think we got close to the station?", "How close were we to finishing?",
      "Has our friendship changed with Sam?", "Where do we stand after the disagreement at work?",
    ]) {
      const p=await f.recall(q,at(12),owner);
      expect(ids(p),q).toEqual([]);
      expect(p.companion?.recollections??[],q).toEqual([]);
      expect(JSON.stringify(p)).not.toMatch(/my address|clarinet/);
    }
    for(const extra of [{withhold_history:true},{reply_style:"task"},{reply_style:"listen"},
      ...["Translate this sentence.","I'm sharing my screen.","Let's role-play.","a".repeat(601)]
        .map(content=>({recent_context:[{role:"user",content}]}))]) {
      const p=await f.recall(question,at(12),{...owner,...extra});
      expect(ids(p),JSON.stringify(extra)).toEqual([]);
      expect(p.companion?.grounding.sources).toEqual([]);
    }
    for (const [suffix,posture] of [["Goodbye.","let_go"],["Just listen.","listen"],
      ["Let's change the subject.","respect_boundary"]]) {
      const p=await f.recall(question+" "+suffix,at(12),owner);
      expect(p.companion?.response.posture,suffix).toBe(posture);
      expect(ids(p)).toEqual([]);
    }
  } finally {f.store.close();}
});

test("reported, retracted, conditional or physically adjacent statements do not imply closeness",async()=>{
  const f=companionFixture();
  try {
    for(const [i,text] of [
      "I felt close to you on the bus.", "I felt close to your daughter when we talked.",
      "I felt close to you when we talked but I was lying.", earlier+" I take that back.",
      "I didn't mean this. "+earlier, "Imagine this. "+earlier, "Sam, "+earlier, "He wrote: "+earlier,
      "I felt close to you when we talked because there was no room to move.", "If "+earlier+" I’d tell you.",
      "I felt close to you when we talked in my play.", "I felt close to you in the crowd.",
    ].entries()) f.seed("line"+i,at(i+1),text,moment);
    for(const [i,extra] of [{companion_curation:false},{author_id:"guest",thread_id:"other"},assistant,
      {evidence_root_ids:["story:invalid1"]},{metadata:{part_count:2}}].entries())
      f.seed("invalid"+i,at(i+1),earlier,moment,extra);
    f.seed("weak",at(15),earlier,{...moment,confidence:0.2});
    f.seed("clipped",at(16),earlier+" I lied.",{...moment,object:earlier});
    const p=await f.recall(question,at(19),owner);
    expect(ids(p)).toEqual([]);
    expect(p.agent_context).not.toMatch(/recall.*close|clarinet/);
  } finally {f.store.close();}
});

test("a reported reaction stays a report without assigning blame or treating silence as forgiveness",async()=>{
  const f=companionFixture();
  try {
    const read=(options={})=>f.recall(after,at(12),{...owner,...options});
    f.seed("first",at(1),"You mocked my handwriting. I’m hurt.");
    f.seed("distractor",at(3),"My brother mocked my coat. I’m hurt.");
    f.seed("second",at(4),"I accept your apology about the note.");
    const before=await read();
    expect(ids(before)).toEqual(["first","second"]);
    expect(before.agent_context).toContain("your reaction and reported hurt");
    expect(before.agent_context).toContain("accepted an apology");
    expect(before.agent_context).not.toMatch(/handwriting|coat|note/);
    expect(before.companion?.relationship.repair).toBe("settled");
    f.seed("limit",at(6),"I am angry with you for teasing me after I asked you to stop.");
    const later=await read();
    expect(later.agent_context).toContain("ignored boundary");
    expect(later.companion?.relationship.repair).toBe("unresolved");
    expect((await read({companion_details:false})).agent_context).not.toMatch(/your reaction and reported hurt|accepted an apology|ignored boundary/);
    f.remove("limit");
    expect((await read()).agent_context).toEqual(before.agent_context);
    f.remove("first");
    expect(ids(await read())).toEqual(["second"]);
    f.remove("second");
    expect(ids(await read())).toEqual([]);
  } finally { f.store.close(); }
});

test("time and candor qualify a private question without supplying a new relationship claim",async()=>{
  const f=companionFixture();
  try {
    f.seed("a",at(2),"I trust you. I dread my next clarinet recital.");
    f.seed("b",at(4),"You hurt me over the recital.");
    f.seed("c",at(9),"I forgive you for the recital.");
    f.seed("d",at(10),"I trust you.",{},assistant);
    for (const q of [
      "How are things between us right now? Please be honest.",
      "Wren, where do we stand with each other these days?",
      "Be honest with me. How do you feel about our friendship lately?",
      "Do you think we’re close now? I can take an honest answer.",
      "Has our relationship changed? Tell me the truth.",
    ]) {
      const open=await f.recall(q,at(7),owner);
      expect(ids(open),q).toEqual(["a","b"]);
      expect(open.companion?.relationship.repair).toBe("unresolved");
      const healed=await f.recall(q,at(13),owner);
      expect(ids(healed),q).toEqual(["a","b","c"]);
      expect(healed.companion?.turn.cues).toEqual([]);
      expect(healed.companion?.relationship.repair).toBe("healing");
      expect(healed.companion?.response.milestones_included).toBe(true);
      expect(healed.tokens_used).toBe(memoryTokens(healed.agent_context!));
      expect(JSON.stringify(healed)+instructions(healed)).not.toMatch(/clarinet|recital|forgive you for/i);
      for(const opts of [{token_budget:0},{withhold_history:true},{conversation_scope:"thread",thread_id:"other"},
          {unverified_speaker:true,thread_id:"other",conversation_scope:"thread"}]) {
        const p=await f.recall(q,at(13),{...owner,...opts});
        expect(ids(p),q).toEqual([]);
        expect(p.agent_context).not.toMatch(/2026-|recital/);
      }
    }
    f.remove("c");
    const after=await f.recall("Where do we stand with one another? Be honest.",at(108),owner);
    expect(ids(after)).toEqual(["a","b"]);
    expect(after.agent_context).toContain("without a later sign of repair");
  } finally { f.store.close(); }
});

test("a trailing speaker, separate task or public audience takes precedence over a request for candor",async()=>{
  const f=companionFixture();
  try {
    f.seed("moment",at(1),"I trust you. I kept the blue pennant.");
    const request="How do you feel about our relationship today?";
    for (const query of [
      "Be honest. "+request+" She asked.", "Marta, "+request, request+" Should I say this to Pat?",
      request+" I can take it. Read this as Kim.",request+" That’s my opening line.",
      request+" Tell my brother.",request+" I’m sharing my screen.",
      request+" Be honest."+" Yes.".repeat(23)+" This is dialogue.",
      "Hi! ".repeat(18)+request+" Repeat this.",request+" Just listen.",
      "Please don’t bring up the past. "+request,request+" I can't breathe.",
    ]) {
      const p=await f.recall(query,at(4),owner);
      expect(ids(p),query).toEqual([]);
      expect(p.agent_context,query).not.toMatch(/pennant|2026-|trust/);
    }
  } finally {f.store.close();}
});
