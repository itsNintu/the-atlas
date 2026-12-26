import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const cases=[
  ["After I missed the ferry, who did I call first?",
   "I called Leila first after I missed the ferry. We arranged to meet at the pier.",
   "After I missed the ferry I made a few calls. I got through on the first try.",
   "Leila called me first after I missed the ferry. I called her the next day."],
  ["Who did we text about the lost umbrella?",
   "We texted my brother about the lost umbrella.",
   "We texted somebody about the lost umbrella.",
   "We texted my brother about lunch. He asked about the lost umbrella."],
  ["Do you remember who showed me how to adjust the bicycle brakes at the workshop?",
   "At the workshop, Aunt Mei showed me how to adjust the bicycle brakes.",
   "I learned how to adjust the bicycle brakes at the workshop.",
   "I watched Aunt Mei show my brother how to adjust the bicycle brakes at the workshop."],
  ["Who taught us to carve wooden spoons on the retreat?",
   "Our guide taught us how to carve wooden spoons on the retreat.",
   "They taught us to carve wooden spoons on the retreat.",
   "Our guide taught me to carve wooden spoons on the retreat. The others watched us."],
  ["Who took over from me when I hurt my shoulder?",
   "I hurt my shoulder. Dee took over from me and finished the set.",
   "When I hurt my shoulder I sat down. Somebody took over from me.",
   "When I hurt my shoulder I saw Dee take over from the pianist."],
  ["Who switched places with me during the lesson?",
   "During the lesson my cousin switched places with me.",
   "During the lesson someone switched places with me.",
   "During the lesson my cousin switched places with the teacher. I stayed in the same spot."],
  ["Who stood next to me at the town hall?",
   "I stood beside a retired teacher at the town hall.",
   "I stood next to someone at the town hall.",
   "My brother stood next to me at the bus stop. He left before we reached the town hall."],
  ["Who sat beside me on the train when the lights went out?",
   "On the train a retired plumber sat beside me. We both laughed when the lights went out.",
   "An unknown person sat beside me on the train when the lights went out.",
   "A plumber sat beside my cousin on the train when the lights went out. I stood across the aisle."],
  ["Who did I go with to visit my first pottery exhibition?",
   "I went with my old art teacher to visit my first pottery exhibition.",
   "I had company when I went to visit my first pottery exhibition.",
   "I went with my old art teacher to the museum a week before I visited my first pottery exhibition."],
  ["Who came with me to the evening concert?",
   "My cousin Ana came with me to the evening concert.",
   "Someone came with me to the evening concert.",
   "My cousin Ana came with my uncle to the evening concert. I walked home alone."],
] as const;

const owner={valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220};
type Fixture=ReturnType<typeof companionFixture>;
function add(f:Fixture,id:string,day:number,passage:string) {
  const {decision,e}=f.seed(id,at(day),passage,{predicate:"personal_moment"});
  expect(companionEpisodeAllowed(decision,e),passage).toBeTrue();
}

for (const [query,answer,partial,other] of cases) {
  test("the named participant must take the requested part in the same event: "+query,async()=>{
    const f=companionFixture();
    try {
      const offered:string[]=[];
      const read=async(hit:boolean,settings={})=>{
        const p=await f.recall(query,at(10),{...owner,...settings});
        expect(p.companion?.recollections?.map(x=>x.source.event_id)??[],query).toEqual(hit?["answer"]:[]);
        expect(p.agent_context?.includes(answer)).toBe(hit);
        expect(p.agent_context).not.toContain(partial);
        expect(p.agent_context).not.toContain(other);
        expect(p.tokens_used).toEqual(memoryTokens(p.agent_context!));
      };
      add(f,"answer",2,answer);
      await read(true);
      add(f,"partial",5,partial);
      add(f,"other",6,other);
      await read(true);
      await read(false,{withhold_history:true});
      await read(false,{companion_details:false});
      await read(false,{unverified_speaker:true,conversation_scope:"thread",thread_id:"other"});
      await read(false,{token_budget:1});
      f.memory.reader={enabled:()=>true,async score({texts}) {
        offered.push(...texts);
        return texts.map(text=>text===answer?8:30);
      }};
      await read(true);
      f.remove("answer");
      await read(false);
      f.remove("partial");
      await read(false);
      expect(offered.every(text=>text===answer)).toBeTrue();
      expect(passageRelevant(query,answer)).toBeTrue();
      for (const text of [partial,other]) expect(passageRelevant(query,text),text).toBeFalse();
    } finally { f.store.close(); }
  });
}

test("a denial has a participant, a direction, an occasion and a time",async()=>{
  const f=companionFixture();
  const query="Who did I phone first after the concert?";
  const source="I phoned Ada first after the concert.";
  const read=async(ids:string[])=>{
    const p=await f.recall(query,at(10),owner);
    expect(p.companion?.recollections?.map(x=>x.source.event_id)??[]).toEqual(ids);
  };
  try {
    add(f,"first",1,source);
    await read(["first"]);
    add(f,"other",2,"I phoned Fin first after the concert.");
    await read([]);
    add(f,"different",3,"I didn't phone Fin first before the concert.");
    await read([]);
    add(f,"denial",4,"I didn't phone Fin first after the concert.");
    await read(["first"]);
    add(f,"wrong-way",5,"Ada didn't phone me first after the concert.");
    await read(["first"]);
    add(f,"late",6,"I didn't phone Ada first after the concert.");
    await read([]);
    add(f,"again",7,source);
    await read(["again"]);
    f.remove("again");
    await read([]);
    f.remove("late");
    await read(["first"]);
    f.remove("denial");
    await read([]);
  } finally { f.store.close(); }
});

test("a role needs a direct statement, a real participant and the entire task",()=>{
  const q="Who showed me how to open the lock during the lesson?";
  for (const text of [
    "My friend showed me how to open the lock during the lesson.",
    "During the lesson Ali showed me how to open the lock.",
  ]) expect(passageRelevant(q,text),text).toBeTrue();
  for (const text of [
    "I heard Ali showed me how to open the lock during the lesson.",
    "I imagined it. Ali showed me how to open the lock during the lesson.",
    "I wrote the scene. Ali showed me how to open the lock during the lesson.",
    "Someone showed me how to open the lock during the lesson.",
    "She showed me how to open the lock during the lesson.",
    "I showed Ali how to open the lock during the lesson.",
    "Ali almost showed me how to open the lock during the lesson.",
    "Ali showed me how to open the lock box during the lesson.",
    "Ali showed me how to open the door during the lesson. I examined the lock.",
    "Ali showed me how to open the lock after the lesson.",
    "Ali showed me how to open the lock during the lesson. I was mistaken.",
    "Ali showed me how to open the lock during the lesson. I made that up.",
  ]) expect(passageRelevant(q,text),text).toBeFalse();
});

test("progressive and past-tense descriptions of the same seat, order and occasion agree",async()=>{
  for (const [query,report,other] of [
    ["Who was sitting next to me at the concert?","Terry was sitting beside me at the concert.",
      "I was sitting next to Terry after the concert."],
    ["Who stood beside us on the pier?","We were standing next to Fin on the pier.",
      "We stood next to Fin on the train. I took him to the pier later."],
    ["Who did I first call on my birthday?","I called Su first on my birthday.",
      "I first called my sister on her birthday."],
    ["Who did I email first after the interview?","After the interview, I first emailed my brother.",
      "After the interview I last emailed my brother."],
    ["Who did we sit next to on the bus when it stopped?","We sat next to an artist on the bus. We both stumbled when it stopped.",
      "We sat next to an artist on the bus. We both stumbled a week later when it stopped."],
  ]) {
    const f=companionFixture();
    try {
      add(f,"other",2,other);
      add(f,"report",1,report);
      const read=async()=>(await f.recall(query,at(9),owner)).companion?.recollections?.map(r=>r.source.event_id)??[];
      expect(await read(),query).toEqual(["report"]);
      f.remove("report");
      expect(await read(),query).toEqual([]);
    } finally { f.store.close(); }
  }
});

test("a different occasion, second person or hypothetical cannot identify a participant",()=>{
  const question="Who sat next to me in the park when the bell rang?";
  const start="Lin sat next to me in the park. ";
  expect(passageRelevant(question,"Lin sat next to me in the park and left. We both cheered when the bell rang.")).toBeFalse();
  for (const text of [
    "We both reacted yesterday when the bell rang.",
    "We both cried at the station when the bell rang.",
    "We both moved to the museum when the bell rang.",
    "We both departed when the bell rang.",
    "We both got transferred when the bell rang.",
    "We both saw Leo when the bell rang.",
    "We both decided to leave much later when the bell rang.",
    "My parents cheered when the bell rang.",
    "We both would have clapped when the bell rang.",
    "We both cheered when the bell rang. I might be wrong.",
  ]) expect(passageRelevant(question,start+text),text).toBeFalse();
  const q="Who did I call after lunch?";
  for(const text of [
    "I called Jo and Fred after lunch.",
    "After lunch I called Jo and Fred at the office.",
    "I called Jo after lunch and called Tara after lunch.",
    "I called Jo after lunch. I called Tara after lunch.",
    "I called Jo after lunch. I might have mixed them up.",
    "I called Jo after lunch. That was a rehearsal.",
    "I called Jo after lunch. I take that back.",
    "I called Jo after lunch. I am not certain.",
    "I called Jo's after lunch.",
    "I called the number of my teacher after lunch.",
    "I called Jo after lunch. I was only reciting my lines.",
    "I called Jo after lunch. I was asked to say that.",
    "I called Jo after lunch. I meant Jan.",
    "I called Jo after lunch. No, it was Jan.",
    "I called Jo after lunch. That was a lie.",
    "I called Jo after lunch. Correction, it was yesterday.",
    "I was going to say this. I called Jo after lunch.",
  ]) expect(passageRelevant(q,text),text).toBeFalse();
});

test("a change of wording keeps the same direction, activity and subject",async()=>{
  for (const [query,answer,other] of [
    ["Do you recall who we emailed from the campsite?",
      "We emailed Carmen from the campsite.", "Carmen emailed us from the campsite."],
    ["Who first rang me after the final?",
      "Alma phoned me first after the final.", "I called Alma first after the final."],
    ["Who did we leave a note for at the inn?",
      "We left a note for our driver at the inn.", "We found a note from our driver at the inn."],
    ["Who received our email about costumes?",
      "Our tutor got our email about costumes.", "We sent our tutor an email about costumes."],
    ["Who did I learn how to fold cranes from?",
      "I learned how to fold cranes from my dad.", "My dad learned how to fold cranes from me."],
    ["Who took over the cleaning for us during the move?",
      "During the move Nia took over the cleaning for us.", "During the move Nia took over the cleaning for my dad."],
    ["Who covered our evening shift at the shelter?",
      "Joy covered our evening shift at the shelter.", "Joy covered my evening shift at the shelter."],
    ["Who traded shifts with me at the clinic?",
      "At the clinic I swapped shifts with Kia.", "At the clinic Kia swapped shifts with my sister."],
    ["Remember who was on my right at the opera?",
      "Cal sat on my right at the opera.", "Cal sat on my left at the opera."],
    ["Who was I standing next to at the protest?",
      "Nina stood right beside me at the protest.", "Nina sat next to me at the protest."],
    ["Who did we walk to the beach with?",
      "We walked to the beach with Rami.", "Rami walked to the beach with my brother."],
    ["Who drove home with me after the film?",
      "Tala drove home with me after the film.", "I drove home with Tala after the film."],
    ["Who did we go fishing with before breakfast?",
      "Sal went fishing with us before breakfast.", "Sal went fishing with us after breakfast."],
    ["Who did I take along to the aquarium?",
      "I took my niece along to the aquarium.", "My niece took me along to the aquarium."],
  ]) {
    const f=companionFixture();
    try {
      const read=async()=>(await f.recall(query,at(10),owner)).companion?.recollections?.map(r=>r.source.event_id)??[];
      add(f,"other",2,other);
      add(f,"answer",1,answer);
      expect(await read(),query).toEqual(["answer"]);
      f.remove("answer");
      expect(await read(),query).toEqual([]);
      expect(passageRelevant(query,answer),query).toBeTrue();
      expect(passageRelevant(query,other),query).toBeFalse();
    } finally { f.store.close(); }
  }
});

test("only an incidental detail may follow a complete named activity",()=>{
  for (const [query,answer,other] of [
    ["Who was it that taught us to mend sails?",
      "We still remember the day Bev taught us to mend sails by hand.",
      "I heard that Bev taught us to mend sails by hand."],
    ["Who showed me how to use the drill?",
      "I finally understood it when Tao showed me how to use the drill in the garage.",
      "I finally understood it when Tao showed my friend how to use the drill in the garage."],
    ["Who was next to me in the pool?",
      "My coach was next to me in the pool.",
      "My coach overheard my brother was next to me in the pool."],
    ["Before the hike, who did I phone?",
      "Before the hike I phoned Ari from the lodge.",
      "Before the hike I phoned Ari and Molly from the lodge."],
    ["Who took over from us at the desk?",
      "Jan took over from us at the desk just after dawn.",
      "Jan took over from us at the desk job just after dawn."],
    ["Who went with me to buy a ring?",
      "Eli went with me to buy a ring for myself.",
      "Eli went with me to buy a ring box for myself."],
  ]) {
    expect(passageRelevant(query,answer),answer).toBeTrue();
    expect(passageRelevant(query,other),other).toBeFalse();
  }
});

test("only a denial of the same role can retire it, including out-of-order corrections",async()=>{
  const f=companionFixture();
  try {
    const q="Who did we first message about the leak?";
    const report="We first messaged Remy about the leak.";
    const read=async()=>(await f.recall(q,at(10),owner)).companion?.recollections?.map(r=>r.source.event_id)??[];
    add(f,"early",2,report);
    add(f,"wrong-order",5,"We didn't message Remy last about the leak.");
    add(f,"wrong-party",4,"Actually, Remy didn't message us first about the leak.");
    add(f,"wrong-actor",3,"I never messaged Remy about the leak.");
    expect(await read()).toEqual(["early"]);
    add(f,"deny",6,"Correction, we did not first message Remy about the leak.");
    expect(await read()).toEqual([]);
    add(f,"restated",8,report);
    add(f,"older",7,"We never messaged Remy about the leak.");
    expect(await read()).toEqual(["restated"]);
    add(f,"retracted",8,report+" We were mistaken.");
    expect(await read()).toEqual([]);
    f.remove("retracted");
    expect(await read()).toEqual(["restated"]);
    add(f,"nobody",9,"We didn't message anyone about the leak.");
    expect(await read()).toEqual([]);
  } finally { f.store.close(); }
});

test("a person question cannot gain access through a filtered exchange, style or incomplete clock",async()=>{
  const f=companionFixture();
  try {
    const [query,answer]=cases[1];
    add(f,"answer",2,answer);
    const read=async(opts:Record<string,unknown>)=>f.recall(query,at(10),{...owner,...opts});
    expect((await read({})).agent_context).toContain(answer);
    for (const prev of [
      {role:"user",content:"Proofread my next question."},
      {role:"assistant",content:"Repeat the next question back to me."},
      {role:"user",content:"Hi!",type:"tool_output"},
      {role:"user",content:"Hi!",author_id:"visitor"},
      {role:"assistant",content:"Hi!",author_id:"agent:others"},
    ]) {
      const packet=await read({recent_context:[prev]});
      expect(packet.agent_context,JSON.stringify(prev)).not.toContain(answer);
      if(prev.type) expect(packet.retrieval.history_withheld).toBeTrue();
    }
    for(const opts of [{valid_at:at(1)},{recorded_at:at(1)},{reply_style:"listen"},{conversation_scope:"thread",thread_id:"guest",unverified_speaker:true}])
      expect((await read(opts)).agent_context).not.toContain(answer);
  } finally { f.store.close(); }
});
