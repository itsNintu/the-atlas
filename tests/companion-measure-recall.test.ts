import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

function history() {
  const f=companionFixture();
  const tell=(id:string,day:number,text:string)=>{
    const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e),text).toBe(true);
  };
  const ask=async(query:string,id="",extra={})=>{
    const packet=await f.recall(query,at(20),{
      companion_details:true,unverified_speaker:false,valid_at:undefined,token_budget:220,...extra,
    });
    expect(packet.companion?.recollections?.map(row=>row.source.event_id)??[],query).toEqual(id?[id]:[]);
    expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
    expect(packet.tokens_used).toBeLessThanOrEqual(packet.token_budget);
    return packet.agent_context;
  };
  return {...f,tell,ask};
}

const cases=[
  ["How much olive oil did I use in the flatbread?",
    "I used three tablespoons of olive oil in the flatbread and baked it in the oven.",
    "I used olive oil in the flatbread and baked it for twelve minutes.",
    "I used four tablespoons of olive oil in the focaccia."],
  ["How much cinnamon did we add to the batter?",
    "We mixed half a teaspoon of cinnamon into our batter.",
    "We mixed cinnamon into the batter with two eggs.",
    "We mixed two teaspoons of cinnamon into our icing."],
  ["How much varnish did I pour into the sprayer?",
    "I poured 1.5 liters of varnish into the sprayer and cleaned the bench.",
    "I poured varnish into the sprayer from a two liter tin.",
    "I poured 20 ml of thinner into the sprayer."],
  ["How much lemon juice did I use in the glaze?",
    "In the glaze I used 65ml lemon juice.",
    "I used lemon juice in the glaze with 100g sugar.",
    "I used 60 ml of lemon extract in the glaze."],
  ["How many cups of oats did I cook for the picnic?",
    "I cooked four cups of oats for the picnic in the copper pan.",
    "I cooked four bowls of oats for the picnic.",
    "I served four cups of oats for the picnic."],
  ["How many prints did I sell at the gallery?",
    "I sold seven prints at the gallery after lunch.",
    "I sold prints at the gallery for seven dollars.",
    "We sold three prints at the gallery."],
  ["How many minutes did I boil the beets for?",
    "I boiled the beets for twelve minutes on the stove.",
    "I boiled the beets for an hour.",
    "I washed the beets and boiled the carrots for ten minutes."],
  ["How far did we cycle downhill along the canal?",
    "We cycled 2.5 km downhill along the canal before sunset.",
    "We cycled downhill along the canal for half an hour.",
    "We cycled 10 km uphill along the canal."],
  ["How many miles did I jog along the cliffs?",
    "I jogged half a mile along the cliffs.",
    "I jogged 800 meters along the cliffs.",
    "I walked six miles along the cliffs."],
  ["How long did I wait for the shuttle near the cafe?",
    "I waited near the cafe for the shuttle for half an hour in the rain.",
    "I waited near the cafe for the shuttle until noon.",
    "I waited near the cafe for a taxi for thirty minutes."],
  ["How long did we stay at the seaside inn?",
    "We spent six nights at the seaside inn.",
    "We stayed at the seaside inn in August.",
    "We spent seven nights at the riverside inn."],
] as const;

for (const [query,answer,partial,other] of cases) {
  test("an explicit quantity survives a similar report and a missing amount for "+query,async()=>{
    const f=history();
    try {
      f.tell("original",3,answer);
      expect(await f.ask(query,"original")).toContain(answer);
      f.tell("partial",5,partial);
      f.tell("other",2,other);
      expect(await f.ask(query,"original")).toContain(answer);
      f.remove("original");
      expect(await f.ask(query)).not.toContain(answer);
    } finally {f.store.close()}
  });
}

test("an incidental clause cannot supply the measure, qualify it or disclose a private detail",async()=>{
  const f=history();
  const [query,answer]=cases[0];
  try {
    let calls=0;
    f.memory.reader={enabled:()=>true,async score(){calls++;return undefined}};
    for (const [i,claim] of [
      "I used three tablespoons of olive oil in the flatbread and mixed in another spoonful.",
      "I used three tablespoons of olive oil in the flatbread and left half of it behind.",
      "I used three tablespoons of olive oil in the flatbread and cleaned my medical equipment.",
      "I used three tablespoons of olive oil in the flatbread. I estimated the amount.",
      "I used about three tablespoons of olive oil in the flatbread.",
      "I used three tablespoons of olive oil in the flatbread in my script.",
      "I planned to use three tablespoons of olive oil in the flatbread.",
      "I used olive oil in the flatbread and measured three tablespoons of sugar.",
      "I used three tablespoons of olive oil in the flatbread glaze.",
    ].entries()) {
      f.tell("other"+i,i+1,claim);
      await f.ask(query);
      f.remove("other"+i);
    }
    f.tell("answer",12,answer);
    await f.ask(query,"answer");
    for (const opts of [{withhold_history:true},{companion_details:false},{token_budget:1},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},{valid_at:at(14)},
        {recent_context:[{role:"user",content:"Proofread my next question."}]}]) {
      expect(await f.ask(query,"",opts)).not.toContain(answer);
    }
    expect(calls).toBe(0);
  } finally {f.store.close()}
});

test("a denial, a conflicting measure and a clipped source cannot settle the amount",async()=>{
  const f=history();
  const [query,answer]=cases[2];
  try {
    f.seed("part",at(1),answer+" I take that back.",{predicate:"personal_moment",object:answer});
    f.seed("dependent",at(2),answer,{predicate:"personal_moment"},{causal_parent_ids:["story:part"]});
    await f.ask(query);
    f.tell("answer",3,answer);
    await f.ask(query,"answer");
    f.tell("conflict",4,"I poured 2 liters of varnish into the sprayer.");
    await f.ask(query);
    f.remove("conflict");
    await f.ask(query,"answer");
    f.tell("qualified",4,"I poured 2 liters of varnish into the sprayer and left half behind.");
    await f.ask(query);
    f.remove("qualified");
    await f.ask(query,"answer");
    f.tell("denial",5,"I never poured varnish into the sprayer.");
    await f.ask(query);
    f.tell("confirmed",6,answer);
    await f.ask(query,"confirmed");
    f.tell("retraction",7,"I was wrong about the amount of varnish.");
    await f.ask(query);
  } finally {f.store.close()}
});
