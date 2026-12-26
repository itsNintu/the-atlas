import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope,type SupportStyle} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
type Case={condition:string;action:string;style:SupportStyle;yes:string[];no:string[];instruction:RegExp};

const examples:Case[]=[
  {condition:"I'm overwhelmed by packing for my move",action:"suggest one small step",style:"advise",instruction:/one practical option/,
    yes:["I'm overwhelmed by packing for my move tonight. I can hardly see my bed.",
      "I'm still overwhelmed by packing for my move again.","I feel overwhelmed by packing for my move right now."],
    no:["I'm overwhelmed by packing for my holiday again.","I'm overwhelmed by the move tonight.",
      "I'm overwhelmed by packing for my move yesterday.","I'm overwhelmed by packing for my move. I finished it.",
      "I'm overwhelmed by packing for my move. I'm fine now.",
      "I'm overwhelmed by packing for my move. I only want company.","My sister is overwhelmed by packing for my move."]},
  {condition:"I make a mistake at home",action:"please be gentle with me",style:"gentle",instruction:/Be gentle/,
    yes:["I made a mistake at home today. I ordered the wrong paint for the bedroom.",
      "I've just messed up at home.","I got something wrong at home again.",
      "I made a mistake at home by ordering the wrong color.","I messed up at home when I ordered the tiles.",
      "I made a mistake at home in the garage."],
    no:["My sister made a mistake at home today.","I made a mistake at school today.","I made a mistake at work. I am home now.",
      "I made a mistake at home last month.","I messed up at home in 2018.","I got something wrong at home when I was little.",
      "I made a mistake at home in the summer of 2017.","I made a mistake at home and then fixed it.",
      "I messed up at home today. I've fixed it.","I messed up at home in my old garage.",
      "I messed up at home. It was years ago.","I made a mistake at home. It wasn't me.",
      "I made a mistake at home today. Can you explain how paint dries?","I made a mistake at home today. Be blunt."]},
  {condition:"I get stuck planning lunch",action:"give me a practical suggestion",style:"advise",instruction:/one practical option/,
    yes:["I'm stuck planning lunch.","I'm stuck planning lunch. I have bread and two ripe tomatoes.",
      "I'm still stuck planning lunch. All I have is a little cheese, mustard and bread."],
    no:["I'm stuck cooking lunch.","I'm stuck planning dinner.","I'm stuck planning lunch for my entire department.",
      "My sister is stuck planning lunch.","I'm stuck on my homework. I'm planning lunch later.",
      "I was stuck planning lunch.","I'm stuck planning lunch. I figured it out.",
      "I'm stuck planning lunch. I have a cookbook about bread.","I'm stuck planning lunch. I have a rice cooker.",
      "I'm stuck planning lunch. I have a question about my train.","I'm stuck planning lunch. Just listen."]},
  {condition:"I complain about my bike chain",action:"offer one practical tip",style:"advise",instruction:/one practical option/,
    yes:["Ugh, my bike chain keeps falling off. It’s so annoying.","My bike chain keeps slipping. That's frustrating.",
      "Wren, my bike chain keeps jamming. That's really irritating."],
    no:["My bike chain keeps slipping.","My bike chain used to slip. That's frustrating.","His bike chain keeps slipping. It's so annoying.",
      "My friend’s bike chain keeps slipping. It’s so annoying.","My bike chain keeps slipping. It's so funny.",
      "My bike chain keeps slipping. It's frustrating for Lee.","My bike chain keeps slipping. How do gears work?",
      "My bike chain keeps slipping. That's frustrating. Just listen.","Ugh, Lee, my bike chain keeps slipping. It's so annoying."]},
  {condition:"I tell you about losing a match",action:"avoid jokes",style:"no_jokes",instruction:/jokes and teasing/,
    yes:["I lost my tennis match today.","I just lost a doubles match by two points.","I lost the match by a goal. I'm upset."],
    no:["My brother lost his tennis match.","I won my tennis match.","I lost my ticket for the match.",
      "I lost my tennis match ticket.","I lost my doubles match yesterday.","I lost a match in my kitchen.",
      "I nearly lost my match.","I lost the match. Actually I won.","I lost my chess match. Make me laugh."]},
  {condition:"I tell you I've missed a train",action:"please leave the jokes out",style:"no_jokes",instruction:/jokes and teasing/,
    yes:["I missed my train by about a minute. Now I've got an hour to kill.",
      "I just missed the train.", "Wren, I missed the train.", "I've missed my train again. I have to wait another twenty minutes.",
      "I missed my train by thirty seconds. I'm upset."],
    no:["My brother missed the train.", "I caught my train. I missed my bus.", "I'm about to miss my train.",
      "I almost missed the train.", "I missed the train yesterday.", "I missed my train last month.",
      "I miss my train rides.", "I missed my train stop.", "I missed my train. Actually I made it.",
      "I missed the train. I checked the list twice.", "I've missed my train. I have to wait for my sister.",
      "I missed my train. I have no time to wait.", "I missed the train. I have zero minutes to kill.",
      "I missed my train. Can you find me a bus?", "I missed my train. Tell me a joke."]},
  {condition:"I miss my bus",action:"please hear me out",style:"listen",instruction:/No advice/,
    yes:["I missed my bus this morning.", "I have just missed a bus by two minutes.", "I missed the bus. I have an hour to wait."],
    no:["I missed my train.", "I miss my bus.", "I missed my bus stop.", "I missed your bus.",
      "I missed the bus. That was a line in a play.", "The bus is running late.", "I missed the bus. What should I do?"]},
  {condition:"I talk about a difficult day at work",action:"always ask whether I'm open to advice first",style:"ask_first",instruction:/Hold advice/,
    yes:["I had a hard day at work. I missed an important meeting.","I'm having a bad day at work.","I had a tough day at work today."],
    no:["My colleague had a difficult day at work.","I had a tough day at school. I missed an important meeting.",
      "I had a difficult day at work. I lost my wallet in March.",
      "I had a difficult day last year.","I had a bad day at work years ago.","I had a bad day at work. That was last year.",
      "I had a bad day at work. I need an idea for dinner.","I had a rough day at work. How can I sort this out?",
      "I’m upset about work.","I had a rough day at work. Just listen."]},
];

for(const {condition,action,style,yes,no,instruction} of examples) {
  test("only a direct, current report selects the response for "+condition,async()=>{
    const source="Whenever "+condition+", "+action+".";
    const rule=parseSupport(source,"wren");
    expect(rule?.style,source).toBe(style);
    const f=companionFixture(":memory:",omitted);
    try {
      const {e,decision}=f.seed("ask",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      const read=(query:string,opt={})=>f.recall(query,at(8),{...owner,...opt});
      for(const query of yes) {
        expect(supportMatch(rule!,query,responseTurn(query,undefined,"wren"),[],"wren"),query).toBeGreaterThan(1);
        expect(currentSupportConditions(query,"wren")?.map(supportScope),query).toContain(supportScope(rule!));
        const packet=await read(query);
        expect(packet.companion?.response.preference,query).toMatchObject({style,source:{event_id:"ask"}});
        expect(atlasTurnInstructions(packet as AtlasPacket),query).toMatch(instruction);
        expect(packet.agent_context).not.toContain(source);
      }
      for(const query of [...no, "Lee, "+yes[0], "My friend said, “"+yes[0]+"”", "Translate this. "+yes[0]])
        expect((await read(query)).companion?.response.preference,query).toBeUndefined();
      for(const opt of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
          {conversation_scope:"thread",unverified_speaker:true,thread_id:"guest"}])
        expect((await read(yes[0],opt)).companion?.response.preference).toBeUndefined();
      f.event("stop","I withdraw my request for when "+condition+".",at(3));
      expect(await f.worker.runOnce()).toBe(true);
      expect((await read(yes[0])).companion?.response.preference).toBeUndefined();
      f.remove("stop");
      expect((await read(yes[0])).companion?.response.preference?.style).toBe(style);
      f.remove("ask");
      expect((await read(yes[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("having a hard day still requires a present time reference, even if an earlier mishap is clear",()=>{
  const rule=parseSupport("When I'm having a bad day at work, please listen.")!;
  for(const query of ["I had a bad day at work.","I had a bad day at work. I missed an important meeting."])
    expect(supportMatch(rule,query,responseTurn(query),[],"wren")).toBe(0);
});

test("a planning difficulty is distinct from a one-time request or a qualified task",()=>{
  for(const source of ["I'm stuck planning lunch. Please help me.", "Whenever I get stuck planning lunch, offer one practical step for now.",
    "Before I get stuck planning dinner, give me advice.", "Whenever my aunt gets stuck planning lunch, give me advice.",
    "When I get stuck planning breakfast for a large group, offer one practical step.",
    "When I lose a match for the first time, avoid jokes.","Before I tell you about losing a match, avoid jokes."])
    expect(parseSupport(source),source).toBeUndefined();
});

for (const [source,withdrawal,query,neighbor] of [
  ["When I get stuck, give me advice.","advice when I get stuck planning dinner.",
    "I'm still stuck planning dinner.","I'm stuck planning lunch."],
  ["Whenever I make a mistake, please be gentle with me.","gentle replies when I make a mistake at work.",
    "I made a mistake at work again.","I made a mistake at home today."],
  ["Whenever I feel overwhelmed, give me one practical step.","advice when I feel overwhelmed by my chores.",
    "I feel overwhelmed by my chores again.","I feel overwhelmed by schoolwork today."],
  ["When I complain, give me advice.","advice when I complain about my phone.",
    "My phone keeps freezing. It’s frustrating.","My laptop keeps freezing. It's frustrating."],
  ["When I have a setback, please avoid jokes.","no jokes when I tell you about losing a match.",
    "I just lost a volleyball match.","I didn't make the team."],
  ["When I have a setback, please avoid jokes.","no jokes when I miss a ferry.",
    "I missed my ferry. Now I have to wait an hour.","I missed my flight."],
  ["When I lose a match, please avoid jokes.","no jokes when I lose a tennis match.",
    "I lost a tennis match this evening.","I lost a badminton match."],
]) test("a narrow refusal still applies after renewing "+source,async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    f.seed("broad",at(1),source,episode);
    expect(await read(query)).toBe("broad");
    f.event("stop","I withdraw my request for "+withdrawal,at(2));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await read(query)).toBeUndefined();
    f.seed("again",at(3),source,episode);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await read(query)).toBeUndefined();
    expect(await read(neighbor)).toBe("again");
    f.remove("stop");
    expect(await read(query)).toBe("again");
  } finally {f.store.close()}
});

for(const [source,condition,oldTopic,query] of [
  ["Whenever I lose a match, avoid jokes.","I mention losing my match","losing my match","I lost my chess match."],
  ["When I lose a tennis match, avoid jokes.","I talk about losing tennis matches","losing tennis matches","I lost a tennis match."],
  ["When I miss my train, avoid jokes.","I tell you about missing the train","missing the train","I missed my train."],
  ["When I tell you I missed a flight, avoid jokes.","I miss my flight","flight","I missed my flight."],
  ["When I'm having a hard day at work, listen first.","I talk about a bad day at work","bad day at work","I'm having a hard day at work."],
  ["Whenever I mention a bad day at school, please listen.","I mention rough days at school","rough days at school",
    "I had a difficult day at school. I forgot my lunch."],
]) test("a literal topic withdrawal for "+oldTopic+" survives raw expiry",async()=>{
  for(const privateSource of [false,true]) {
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async()=>(await f.state(query,at(7),owner)).response.preference?.source.event_id;
      f.seed("ask",at(1),source,episode);
      expect(await read()).toBe("ask");
      const withdrawal="I withdraw my request for when "+condition+".";
      if (privateSource) {
        f.event("stop",withdrawal,at(2));
        expect(await f.worker.runOnce()).toBe(true);
      } else f.seed("stop",at(2),withdrawal,{kind:"assertion",subject:"Alex",predicate:"takes_back",
        object:"a standing request",scope:"business:alex"});
      const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='stop'");
      const key=hash(JSON.stringify([...(privateSource?["private"]:[]),id,JSON.stringify(["topic",oldTopic])]));
      expect(f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id).changes).toBe(1);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",id).content).toBeNull();
      expect(await read()).toBeUndefined();
      f.remove("stop");
      expect(await read()).toBe("ask");
    } finally {f.store.close()}
  }
});

test("a specific loss and its withdrawal leave the other sport alone",async()=>{
  const f=companionFixture();
  try {
    const read=async(query:string)=>(await f.state(query,at(9),owner)).response.preference?.style;
    f.seed("match",at(1),"When I lose a match, avoid jokes.",episode);
    f.seed("chess",at(2),"When I lose a chess match, please listen.",episode);
    expect(await read("I lost a chess match.")).toBe("listen");
    expect(await read("I lost a tennis match.")).toBe("no_jokes");
    f.seed("stop",at(3),"I withdraw my request for when I lose a chess match.",episode);
    expect(await read("I lost a chess match.")).toBeUndefined();
    expect(await read("I lost a tennis match.")).toBe("no_jokes");
  } finally {f.store.close()}
});
