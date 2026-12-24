import {expect, test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionFixture,at,assistant} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {adaptationQuestion} from "../src/companion-growth.ts";

const question="How have our conversations shaped the way you respond?";
const opts={unverified_speaker:false,companion_details:true,token_budget:180};
const patient="Have you become more patient with me?";
const subjects=[
  ["warmth","warmer","I feel close to you."],
  ["curiosity","curious","I'm curious about the piano."],
  ["playfulness","playful","I'm happy today."],
  ["patience","patient","I'm feeling lonely."],
  ["candor","candid","I trust you."],
  ["humility","humble","You hurt me."],
] as const;

for (const [trait,word,statement] of subjects) {
  test("a specific question about "+trait+" tests the actual dependence on dated signals",async()=>{
    const f=companionFixture();
    const specific="Have I made you "+(word==="warmer"?"":"more ")+word+"?";
    const read=()=>f.recall(specific,at(10),opts);
    try {
      const cold=await read();
      const first=f.seed("older",at(1),statement);
      expect(companionEpisodeAllowed(first.decision,first.e)).toBe(true);
      expect((await read()).companion?.reflection?.observations).toEqual([]);
      f.seed("middle",at(3),statement);
      f.seed("later",at(6),statement);
      const result=await read();
      const projection=(result as AtlasPacket).companion!;
      const explanation=projection.reflection!;
      expect(explanation,statement).toMatchObject({focus:"adaptation",comparison:{trait,encounters:3}});
      expect(explanation.observations.map(s=>s.source.event_id)).toEqual(["older","later"]);
      const c=explanation.comparison!;
      expect(c.current).toBe(projection.character[trait]);
      expect(c.difference).toBeCloseTo(c.current-c.without_signals,3);
      expect(c.difference).toBeGreaterThanOrEqual(0.02);
      expect(c.current).toBeGreaterThan(cold.companion!.character[trait]);
      expect(result.agent_context).toContain("2026-01-01");
      expect(result.agent_context).toContain("2026-01-06");
      expect(result.agent_context).not.toContain(statement);
      expect(result.agent_context).toContain(trait);
      expect(result.memories).toHaveLength(0);
      expect(result.tokens_used).toBe(memoryTokens(result.agent_context!));
      expect(atlasTurnInstructions(result as AtlasPacket)).toContain("modeled response style");
      expect((await f.recall(question,at(10),opts)).companion!.character).toEqual(result.companion!.character);
      expect((await f.state("Hello",at(10),opts)).character).toEqual(result.companion!.character);
      expect((await f.state(specific,at(2),opts)).reflection).not.toHaveProperty("comparison");
      expect((await f.state(specific,at(800),opts)).reflection).not.toHaveProperty("comparison");
      f.remove("older");
      const after=(await read() as AtlasPacket).companion!.reflection!;
      expect(after.comparison?.encounters).toBe(2);
      expect(after.observations.map(s=>s.source.event_id)).toEqual(["middle","later"]);
      f.remove("later");
      const withdrew=await read();
      expect(withdrew.companion?.reflection).not.toHaveProperty("comparison");
      expect(withdrew.agent_context).toBe(cold.agent_context);
      expect(withdrew.agent_context).not.toContain("2026");
      expect(atlasTurnInstructions(withdrew as AtlasPacket)).toContain("too little support");
    } finally { f.store.close(); }
  });
}

test("a change in the response style is a comparison at one instant, holding other sources and familiarity constant",async()=>{
  const data=companionFixture(),control=companionFixture();
  try {
    for (const f of [data,control]) {
      f.seed("noticed",at(2),"I’m curious about the show.");
      f.seed("my view",at(4),"I trust you.");
      f.seed("wonder",at(5),"I am in awe of this city.",{},assistant);
      f.seed("one",at(6),f===data?"I feel vulnerable. I feel proud.":"I feel proud.");
      f.seed("two",at(12),f===data?"I feel lonely. I'm happy.":"I'm happy.");
    }
    const result=await data.recall(question,at(15),opts);
    const detailed=(await data.recall(patient,at(15),opts)) as AtlasPacket;
    const without=await control.state(patient,at(15),opts);
    expect(result.companion!.grounding.independent_experiences).toBe(5);
    expect(result.companion!.relationship.familiarity).toBe(without.relationship.familiarity);
    expect(detailed.companion!.reflection!.comparison!.without_signals).toBe(without.character.patience);
    expect(detailed.companion!.reflection!.comparison!.current).toBeGreaterThan(without.character.patience);
    expect(result.agent_context).toContain("listening longer");
    for(const q of ["How has our history changed your response style?","How has your reply style changed since we first met?",
      "Have our chats shaped your conversational style?","How did our chats affect your reply style, Wren?"]) {
      const p=await data.recall(q,at(15),opts);
      expect(p.companion?.reflection,q).toEqual(result.companion?.reflection);
      expect(p.agent_context,q).toBe(result.agent_context);
      expect(p.memories,q).toEqual([]);
    }
    expect((await data.state("Have I made you more curious?",at(15),opts)).reflection).not.toHaveProperty("comparison");
    expect(data.store.one("SELECT count(*) n FROM memory_events").n).toBe(5);
  } finally { data.store.close(); control.store.close(); }
});

test("one burst, an assistant echo and indirect thanks cannot create a trend",async()=>{
  const f=companionFixture();
  try {
    for (let hour=16;hour<=25;hour++) f.seed("same-"+hour,at(1,hour),"I feel lonely.");
    for (let day=3;day<=9;day++) {
      f.seed("echo-"+day,at(day),"I feel lonely.",{},assistant);
      f.seed("thanks-"+day,at(day),"I'm grateful to my brother.");
    }
    for(const query of [question,patient,"Have I made you warmer?"]){
      const reply=await f.recall(query,at(10),opts);
      expect(reply.companion?.reflection?.focus,query).toBe("adaptation");
      expect(reply.companion?.reflection).not.toHaveProperty("comparison");
      expect(reply.companion?.response.milestones_included).toBe(false);
      expect(reply.agent_context).not.toContain("2026");
    }
    f.seed("again",at(2,16),"I feel vulnerable.");
    // The assistant's own examples already saturate most of the trait.
    // A real 24-hour spread alone cannot establish a material difference.
    expect((await f.state(patient,at(10),opts)).reflection).not.toHaveProperty("comparison");
    for (let day=3;day<=9;day++) f.remove("echo-"+day);
    expect((await f.state(patient,at(10),opts)).reflection).toHaveProperty("comparison");
  } finally { f.store.close(); }
});

test("a host cannot receive a partial example or borrow a different audience",async()=>{
  const f=companionFixture();
  try {
    for (const day of [1,3,5]) f.seed("personal-"+day,at(day),"I'm lonely. I buried the sapphire in the box.",{},
      {thread_id:"garden-"+day});
    const ask=(extra={})=>f.recall(question,at(8),{...opts,...extra});
    const all=await ask({session_start:true,recent_context:[{role:"user",content:"Yesterday's lunch?"}]});
    expect(all.agent_context).toContain("listening longer");
    expect(all.agent_context).not.toContain("sapphire");
    for (const token_budget of [1,all.tokens_used-1,all.tokens_used,all.tokens_used+1]){
      const packet=await ask({token_budget});
      const fits=token_budget>=all.tokens_used;
      expect(packet.agent_context).toBe(fits?all.agent_context:"");
      expect(packet.companion?.response.milestones_included).toBe(fits);
      expect(!!atlasTurnInstructions(packet as AtlasPacket)).toBe(fits);
      expect(packet.tokens_used).toBeLessThanOrEqual(token_budget);
    }
    for (const options of [{companion_details:false},{unverified_speaker:true,conversation_scope:"thread"},
      {conversation_scope:"thread"},{reply_style:"listen"},{reply_style:"task"},{reply_style:"respect_boundary"}]){
      const packet=await ask(options);
      expect(packet.companion?.reflection?.observations??[]).toEqual([]);
      expect(packet.agent_context).not.toMatch(/2026|sapphire|listening longer/);
    }
    expect((await f.recall("Can we stop? "+question,at(9),opts)).companion?.grounding.independent_experiences).toBe(0);
  } finally {f.store.close();}
});

test("a direct question about the assistant's habits has a narrow subject and speaker",()=>{
  for(const q of ["How have I changed you?","Have our talks shaped your character?","Wren, has talking with me changed you?",
    "Hey Wren, how did I change you?", "In what ways have our conversations changed you?",
    "How have you changed since we met?", "Have I changed how you respond to me?",
    "How have you changed since we first met?", "How did our chats shape your style, Wren?"])
    expect(adaptationQuestion(q,"wren"),q).toBe("general");
  expect(adaptationQuestion("Have our conversations made you more patient with me?","wren")).toBe("patience");
  for(const q of ["How have I changed?","How have our chats changed me?", "Do you know if my friend has become more patient?",
    "How has talking to me changed your code?", "How has the updated model influenced you?",
    "How has our history changed my response style?", "Has our history changed your response style guide?",
    "Has our history changed your reply style for Maria?", "How has your response style changed since your update?",
    "What have you learned about the way I work?", "Have I made you more patient with my daughter?",
    "How has your playfulness changed the script?", "Has talking with me made you more careful about my invoices?",
    "Have I made you more curious? Translate that line.", "Mira, how have I changed you?", "He asked, have I made you more patient?",
    "How have you changed since we started writing code?", "‘Have our conversations changed you?’","Pretend. "+question])
    expect(adaptationQuestion(q,"wren"),q).toBeUndefined();
});

const delighted="I am thrilled about the kite festival.";
const wonder="I marvel at the eclipse.";
const playing="Have you become more playful with me?";

test("a recap preserves separate originals and cannot take credit when their timestamps tie",async()=>{
  for (const order of ["a","z"]) for (const source of ["assistant","user"]) {
    const f=companionFixture();
    try {
      for (const day of [1,3]) {
        const key="original"+day;
        f.seed(key,at(day),delighted,{},source==="user"?{}:assistant);
        f.seed(order+day,at(day),delighted,{},source==="user"
          ? {...assistant,causal_parent_ids:["story:"+key]} : {evidence_root_ids:["story:"+key]});
      }
      const before=await f.state(playing,at(6),opts);
      expect(before.grounding.independent_experiences).toBe(2);
      expect(before.grounding.sources.map(s=>s.event_id)).toEqual(["original1","original3"]);
      f.seed("summary",at(5),wonder,{},{...assistant,causal_parent_ids:["story:original1","story:original3"]});
      const after=await f.state(playing,at(6),opts);
      expect(after.character).toEqual(before.character);
      expect(after.grounding).toEqual(before.grounding);
      expect(after.reflection).toEqual(before.reflection);
      if (source==="user") expect(after.reflection).toMatchObject({comparison:{trait:"playfulness",encounters:2}});
      else expect(after.reflection).not.toHaveProperty("comparison");
      f.remove("original1");
      const single=await f.state(playing,at(6),opts);
      expect(single.grounding.independent_experiences).toBe(1);
      expect(single.reflection).not.toHaveProperty("comparison");
    } finally { f.store.close(); }
  }
});

test("separate passages of one approved event retain their own citation for each signal",async()=>{
  const f=companionFixture();
  try {
    const sad="I am grieving for the cat.";
    const passages=[delighted,sad,"I trust you.","I feel close to you."];
    for (const day of [1,4]) {
      const texts=day===1 ? passages : passages.toReversed();
      const {e,decision}=f.seed("occasion"+day,at(day),texts.join(" "),{object:texts[0]});
      for (const object of texts.slice(1))
        f.worker.apply(e,{...decision,object},undefined,"disabled",f.memory.authorize(f.actor,"wren"));
    }
    for(const [query,expected] of [[playing,[delighted]],[patient,[sad]],["How has our relationship changed?",passages.slice(2)]] as const) {
      const state=await f.state(query,at(8),opts);
      expect(state.grounding.independent_experiences).toBe(2);
      const obs=state.reflection!.observations;
      expect(obs).toHaveLength(2*expected.length);
      for (const day of [1,4]) {
        const objects=obs.filter(o=>o.source.event_id==="occasion"+day)
          .map(o=>f.store.one("SELECT object FROM memories WHERE id=?",o.source.memory_id).object);
        expect(objects.sort()).toEqual([...expected].sort());
      }
    }
  } finally { f.store.close(); }
});

test("a signal between the endpoints remains visible and tied messages have no implied order",async()=>{
  for (const overlap of [false,true]) {
    const answers=[];
    for (const key of ["a","z"]){
      const f=companionFixture();
      try {
        for (const day of [1,6]) f.seed("m"+day,at(day),wonder);
        for (const day of overlap ? [1,6] : [2,3,4]) f.seed(key+day,at(day),delighted);
        const packet=await f.recall(playing,at(9),opts);
        answers.push(packet.agent_context);
        expect(packet.companion!.reflection!.observations.map(o=>o.signals).flat().sort())
          .toEqual(["joy","joy","wonder","wonder"]);
        expect(packet.agent_context).toContain(overlap?"joy and wonder":"2026-01-02 joy");
        expect(packet.agent_context!.split(" → ")).toHaveLength(overlap?2:4);
      } finally {f.store.close();}
    }
    expect(answers[0]).toBe(answers[1]);
  }
});

test("explaining playfulness respects fresh sorrow and unresolved harm",async()=>{
  const f=companionFixture();
  try {
    const read=async()=>f.recall("Have you grown less playful with me?",at(6),opts);
    f.seed("day1",at(1),delighted);
    f.seed("day3",at(3),delighted);
    expect((await read()).agent_context).toContain("small joke");
    for (const text of ["I am grieving for the cat.","You hurt me."]) {
      f.seed("distress"+text.length,at(5),text);
      const cautious=await read();
      expect(cautious.agent_context).toContain("set the pace");
      expect(cautious.agent_context).not.toMatch(/small joke|hurt|grief/);
      expect(cautious.companion!.reflection).toHaveProperty("comparison");
      f.remove("distress"+text.length);
    }
  } finally {f.store.close();}
});

test("the same self-description question can reveal six styles without quoting personal history",async()=>{
  const seen=new Set<string>();
  for (const [trait,,statement] of subjects) {
    const f=companionFixture();
    const ask=(q="What is your personality like?")=>f.recall(q,at(10),opts);
    try {
      const cold=await ask();
      expect(cold.companion?.reflection).toMatchObject({focus:"self_description",observations:[]});
      f.seed("older",at(1),statement);
      expect((await ask()).agent_context).toBe(cold.agent_context);
      f.seed("later",at(3),statement);
      const answer=await ask();
      const reflection=(answer as AtlasPacket).companion!.reflection!;
      expect(reflection).toMatchObject({focus:"self_description",comparison:{trait,encounters:2}});
      expect(reflection.observations.map(s=>s.source.event_id)).toEqual(["older","later"]);
      expect(answer.agent_context).toContain(trait);
      expect(answer.agent_context).not.toMatch(/2026|Examples from the user/);
      expect(answer.agent_context).not.toContain(statement);
      expect(answer.companion?.response.milestones_included).toBe(false);
      expect(atlasTurnInstructions(answer as AtlasPacket)).toContain("Answer as an AI");
      seen.add(answer.agent_context!);
      const next=await ask("Wren, who are you?");
      expect(next.agent_context).toContain("AI assistant");
      expect(next.agent_context).toContain(trait);
      const evolution=await ask("How has your personality changed over time?");
      expect(evolution.agent_context).toContain("Leave your earlier style");
      expect(evolution.agent_context).not.toContain("2026");
      f.remove("older");
      expect((await ask()).agent_context).toBe(cold.agent_context);
    } finally {f.store.close();}
  }
  expect(seen.size).toBe(6);
});

test("the ability to disagree is separate from a previously stated value and a user's personal facts",async()=>{
  const f=companionFixture();
  try {
    const why="it leaves room to reconsider a choice";
    const position=f.seed("value",at(3),"I value autonomy because "+why+".",
      {predicate:"agent_values",subject:"autonomy",object:why},assistant);
    expect(companionEpisodeAllowed(position.decision,position.e)).toBe(true);
    for(const word of ["personality","character","values","opinions","preferences"])
      f.seed(word,at(2),"I keep a notebook about "+word+" in my cupboard.",
        {kind:"assertion",subject:"Alex",predicate:"keeps",object:"a notebook about "+word+" in my cupboard"});
    const ask=(q:string)=>f.recall(q,at(10),{...opts,session_start:true});
    for(const q of ["Do you have your own preferences?","Are your opinions your own?",
      "Do you form opinions of your own?","Do you have a mind of your own?"]){
      const answer=await ask(q);
      expect(answer.memories).toEqual([]);
      expect(answer.agent_context).toContain("weigh reasons");
      expect(answer.agent_context).not.toMatch(/autonomy|notebook|fear|2026/);
    }
    for(const q of ["Do you have your own values?","What are your core principles?"]){
      const answer=await ask(q);
      expect(answer.memories).toEqual([]);
      expect(answer.agent_context).toContain(why);
      expect(answer.companion?.principles[0]?.source.event_id).toBe("value");
    }
    expect((await ask("Where is my notebook about personality?")).context).toContain("cupboard");
    f.remove("value");
    expect((await ask("Do you have your own values?")).agent_context).not.toContain(why);
  } finally {f.store.close();}
});

test("self-description respects speaker, budget, purpose, and disclosure limits",async()=>{
  const f=companionFixture();
  const q="What is your personality like?";
  const ask=(query=q,settings={})=>f.recall(query,at(10),{...opts,...settings});
  try {
    for(const day of [2,5]) f.seed("disclosure-"+day,at(day),"I'm curious about the clouds.");
    f.seed("book",at(4),"I wrote a book on personality.",{kind:"assertion",subject:"Alex",predicate:"wrote",object:"a book on personality"});
    const full=await ask(),size=full.tokens_used;
    expect(size).toBe(memoryTokens(full.agent_context!));
    expect(full.agent_context).toContain("curiosity");
    for(const token_budget of [0,1,size-1]){
      const p=await ask(q,{token_budget});
      expect(p.agent_context??"").toBe("");
      expect(p.companion?.reflection??null).toBeNull();
      expect(atlasTurnInstructions(p as AtlasPacket)).toBe("");
      expect(p.companion?.response.tone??"").toBe("");
    }
    expect((await ask(q,{token_budget:size})).agent_context).toBe(full.agent_context);
    for(const query of ["Mira, "+q,"“"+q+"”","Pretend I ask: "+q,"Translate: "+q,"Write a scene. "+q,
        "What is my personality like?", "Who am I?","Describe your character in my novel."]){
      const p=await ask(query);
      expect(p.companion?.reflection?.focus,query).not.toBe("self_description");
      expect(p.agent_context).not.toContain("curiosity");
    }
    for(const content of ["Let's role-play a scene.","You're talking to someone else now.","Pretend you're a pirate.","Translate this next line."]){
      const p=await ask(q,{recent_context:[{role:"user",content}]});
      expect(p.companion?.reflection,content).toBeNull();
      expect(p.agent_context).not.toMatch(/curiosity|book/);
    }
    for(const settings of [{withhold_history:true},{reply_style:"task"},{reply_style:"listen"},
        {companion_details:false},{unverified_speaker:true,conversation_scope:"thread"},
        {conversation_scope:"thread",thread_id:"another"}]){
      const p=await ask(q,settings);
      expect(p.companion?.reflection?.observations??[]).toEqual([]);
      expect(p.agent_context).not.toMatch(/curiosity|book/);
    }
    f.event("arrival","I'm visiting.",at(8),{author_id:"mcp:user:unknown"});
    expect((await ask()).companion?.reflection).toBeNull();
    expect((await ask()).agent_context).not.toContain("curiosity");
  } finally {f.store.close();}
});

test("questions read as lines of an exercise do not invite a personal reply",async()=>{
  const f=companionFixture();
  try {
    for (const day of [1,3]) f.seed("piano"+day,at(day),"I wonder what makes the piano ring.");
    const ask=(q:string,recent_context:{role:string;content:string}[])=>f.recall(q,at(3),{...opts,recent_context});
    const self="What are you like?",mood="How are you feeling?";
    for (const content of ["Repeat after me.","Let's role-play a scene.","Please answer my next question as the Queen.",
        "Could you read this line back to me?", "The next question is a quote from Mia.","Translate the next line into French."]) {
      const recent=[{role:"user",content},{role:"assistant",content:"Go ahead."}];
      for (const q of [self,"Can you have your own opinions?",mood,"Are you curious?","How have you been feeling?"]) {
        const p=await ask(q,recent);
        expect(p.retrieval.history_withheld,content+" "+q).toBe(true);
        expect(p.companion?.grounding.sources).toEqual([]);
        expect(p.companion?.reflection).toBeNull();
        expect(p.agent_context).toBe("");
        expect(atlasTurnInstructions(p as AtlasPacket)).toBe("");
      }
    }
    const ordinary=[{role:"user",content:"I want to know more about you."}];
    for (const q of [self,mood]) expect((await ask(q,ordinary)).agent_context).toContain("curiosity");
  } finally { f.store.close(); }
});
