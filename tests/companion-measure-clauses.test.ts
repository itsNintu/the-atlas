import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220};
function archive() {
  const f=companionFixture();
  const tell=(id:string,day:number,text:string)=>{
    const item=f.seed(id,at(day),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(item.decision,item.e),text).toBeTrue();
  };
  const ask=async(query:string,expected="",options={})=>{
    const reply=await f.recall(query,at(21),{...owner,...options});
    expect(reply.companion?.recollections?.map(r=>r.source.event_id)??[],query).toEqual(expected?[expected]:[]);
    expect(reply.tokens_used).toBeLessThanOrEqual(reply.token_budget);
    expect(reply.tokens_used).toBe(memoryTokens(reply.agent_context!));
    return reply.agent_context!;
  };
  return {...f,tell,ask};
}

// The setting must still be present if the question specifies one.
// Every competing report is independently admissible.
const examples=[
  ["How many sketches did I mail?",
    "I mailed six sketches from the harbor office near the park.",
    "I mailed sketches from the harbor office at noon.","I drew four sketches and mailed the paints."],
  ["How much time did we spend stitching the curtain?",
    "We spent an hour and a half stitching the curtain under the skylight.",
    "We spent the morning stitching the curtain.","We spent an hour washing the curtain."],
  ["How many blocks did I walk to the library?",
    "I walked five blocks to get to the library.",
    "I walked for an hour to get to the library.","I walked two blocks from the library to the cafe."],
  ["At the studio sale, how much did I sell my tripod for?",
    "I sold my tripod for thirty dollars at the studio sale.",
    "I sold my tripod at the studio sale.","I bought my tripod for fifty dollars at the studio sale."],
  ["How many days did it take me to restore my canoe?",
    "It took me three days to restore my canoe.",
    "It took me two weeks to restore my canoe.","It took us four days to restore my canoe."],
  ["What did we spend on museum tickets?",
    "We spent £34 on museum tickets for us and our daughter.",
    "We spent money on museum tickets.","We spent £4 on parking when we collected the museum tickets."],
  ["How many litres did I put into the barrel?",
    "I put 21 litres of sap into the barrel by the shed.",
    "I put sap into the barrel using a two litre flask.","I put 17 litres into the tank by the barrel."],
  ["How much cloth did we use to cover the desk?",
    "We used four metres of cloth to cover the desk.",
    "We used cloth to cover the desk.","We used a metre of ribbon to cover the desk."],
  ["When I emptied the locker, how many notebooks did I keep?",
    "I kept six notebooks when I emptied the locker.",
    "I kept notebooks when I emptied the locker.","I kept ten notebooks when I filled the locker."],
  ["How many laps did we swim in the relay?",
    "We swam 22 laps in the relay at the lake.",
    "We swam laps in the relay at noon.","I swam eleven laps in the relay at the lake."],
] as const;

for (const [query,answer,partial,other] of examples) test("a complete event measurement for "+query,async()=>{
  const f=archive();
  try {
    f.tell("partial",2,partial);
    f.tell("other",3,other);
    await f.ask(query);
    f.tell("answer",1,answer);
    expect(await f.ask(query,"answer")).toContain(answer);
    f.remove("answer");
    expect(await f.ask(query)).not.toContain(answer);
  } finally {f.store.close();}
});

test("an aside cannot supply the action, override a count, expose a confidence or validate a rehearsal",async()=>{
  const f=archive();
  const [query,answer]=examples[0];
  try {
    for (const [i,text] of [
      "I mailed sketches from the office with six envelopes.",
      "I mailed six sketches in the simulation.",
      "I mailed six sketches in a rehearsal for the play.",
      "I mailed six sketches from my private office.",
      "I mailed six sketches from the park and three from the harbor.",
      "I mailed six sketches in the first batch.",
      "I mailed six sketches in the second half of the week. That was my guess.",
      "I mailed six sketches from the town post office. I was wrong.",
    ].entries()) {
      f.tell("other"+i,i+1,text);
      await f.ask(query);
      f.remove("other"+i);
    }
    f.seed("partial",at(9),answer+" I was mistaken.",{predicate:"personal_moment",object:answer});
    f.seed("dependent",at(10),answer,{predicate:"personal_moment"},{causal_parent_ids:["story:partial"]});
    await f.ask(query);
    f.tell("approved",12,answer);
    await f.ask(query,"approved");
    for(const opts of [{token_budget:1},{valid_at:at(11)},{companion_details:false},{withhold_history:true},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
        {recent_context:[{role:"user",content:"Let us translate the next sentence."}]}])
      expect(await f.ask(query,"",opts)).not.toContain(answer);
    f.tell("competing",14,"I mailed seven sketches at the post office.");
    await f.ask(query);
    f.remove("competing");
    f.tell("estimate",14,"I mailed nine sketches. That was just a guess.");
    await f.ask(query);
    f.remove("estimate");
    f.tell("denial",15,"I did not mail any sketches.");
    await f.ask(query);
  } finally {f.store.close();}
});

test("a later denial at the same event also retires a sale named by its price",async()=>{
  const f=archive();
  const [query,answer]=examples[3];
  try {
    f.tell("answer",2,answer);
    f.tell("other",3,"I never sold my tripod at the craft fair.");
    await f.ask(query,"answer");
    f.tell("denial",5,"I never sold my tripod at the studio sale.");
    await f.ask(query);
    f.remove("denial");
    await f.ask(query,"answer");
  } finally {f.store.close();}
});

test("an exact quantity also needs an independent witness, including after a causal correction",async()=>{
  const f=archive();
  const [query,answer]=examples[4];
  const dependent=(key:string,day:number,text:string)=>
    f.seed(key,at(day),text,{predicate:"personal_moment"},{causal_parent_ids:["story:prompt"]});
  try {
    f.tell("prompt",1,"I walked in the meadow and heard a flock of birds.");
    dependent("dependent",2,answer);
    await f.ask(query);
    f.tell("approved",3,answer);
    await f.ask(query,"approved");
    dependent("correction",4,"I was wrong about my canoe.");
    await f.ask(query);
    f.tell("new",5,"It took me six days to restore my canoe.");
    await f.ask(query);
    f.remove("approved");
    await f.ask(query,"new");
  } finally {f.store.close();}
});
