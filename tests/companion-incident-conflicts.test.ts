import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {consistentIncident} from "../src/companion-constraints.ts";
import {eventAgreement,eventWords} from "../src/companion-bindings.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const examples=[
  ["What did the squirrel in my garden take from my picnic instead of eating the nuts?",
    "A squirrel visits my picnic table by the garden every day. I can see it from the window.",
    "I watched a squirrel take a sandwich from my picnic in the garden. It ignored the bowl of nuts.",
    "I saw the squirrel eating nuts at my garden picnic. It took the whole bowl."],
  ["What did the dog bring me from the beach instead of fetching the stick?",
    "My dog followed me to the beach. A child tried to bring me a ball.",
    "I watched the dog ignore the stick and bring me a shoe on the beach.",
    "I watched my dog fetch the stick on the beach instead of bringing me a shoe."],
  ["Which identical snack did Dad and I find we had when we compared lunchboxes on the train?",
    "I took the train with Dad on Saturday. He helped me find the lunchboxes under our seats.",
    "I compared lunchboxes with Dad on the train and we both had the same snack, crackers.",
    "Dad and I compared lunchboxes on the train. We had different snacks."],
  ["What identical snack did Ron and I discover we'd made when we compared lunchboxes?",
    "I showed Ron my new lunchboxes before the picnic. I had made sandwiches for us.",
    "I had a picnic with Ron. We compared lunchboxes and found we'd made the same snack, fruit salad.",
    "Ron and I compared notebooks at the picnic. We bought the same snack."],
  ["What did I leave at the market when I bought pears before milk?",
    "I bought milk before pears at the market and left my scarf at the checkout.",
    "I bought pears before milk at the market and left my coat at the checkout.",
    "I bought milk at the market and left my keys at the checkout."],
  ["What did I break on lap two of the mountain race?",
    "I broke my watch on my first lap of the mountain race.",
    "I broke my glasses on my second lap of the mountain race.",
    "I broke my phone during a lap of the mountain race."],
  ["What did I spill during round three at the tables?",
    "I spilled cider during round two at the tables.",
    "I spilled lemonade during round three at the tables."],
  ["What did we get for winning the relay at the sports festival?",
    "We lost the relay at the sports festival and got a ribbon.",
    "We won the relay at the sports festival and got a trophy.",
    "We ran the relay at the sports festival and got lunch."],
  ["What did I buy after losing the card game at the club?",
    "I won the card game at the club and bought a sandwich.",
    "I lost the card game at the club and bought an orange."],
  ["Why did I drop my suitcase on the way to my cousin's new house?",
    "I dropped my suitcase on the way to my cousin's old house because I tripped.",
    "I dropped my suitcase on the way to my cousin's new house because it burst."],
  ["How did I fix the fence on the east side of my garden?",
    "I fixed the fence on the west side of my garden with nails.",
    "I fixed the fence on the east side of my garden with wire."],
  ["What did I find in my dark blue bag after the picnic?",
    "I found a comb in my gray bag after the picnic.",
    "I found a pencil in my dark blue bag after the picnic."],
  ["Why did I trim my yellow curtain in blue?",
    "I trimmed my purple curtain in blue to match the rug.",
    "I trimmed my yellow curtain in blue to match the sofa.",
    "I shortened my yellow curtain to clear the floor."],
  ["How did I lose the last point of our match at camp?",
    "I won the last point of our match at camp with a long serve.",
    "I lost the last point of our match at camp when the shuttle hit the ceiling."],
] as const;

test("an alternative must be declined in the same account as the action",()=>{
  const asked="what did the dog bring me from the beach instead of fetching the stick";
  const fits=(s:string)=>consistentIncident(asked)?.(s,eventWords(s));
  for (const account of [
    "my dog brought me a shoe from the beach instead of fetching the stick",
    "instead of fetching the stick my dog brought me a ball from the beach",
    "my dog skipped the stick and brought me a toy on the beach",
    "i saw my dog ignore the stick and bring me a ball from the beach",
  ]) expect(fits(account),account).toBe(true);
  for (const account of [
    "my dog brought me a ball from the beach instead of burying the stick",
    "my dog brought me a shoe from the beach instead of fetching the stick insect",
    "my dog brought me a ball from the beach and ignored the bird beside the stick",
    "my dog didn't ignore the stick and brought me a ball from the beach",
    "my dog brought me the stick from the beach instead of fetching the stick",
    "my dog ran past the stick on the beach and tried to bring me a ball",
    "my dog ignored the stick on the beach while i ran home",
    "my dog brought me a toy on the beach i was wrong about it ignoring the stick",
  ]) expect(fits(account),account).toBe(false);
});

test("a shared result keeps the companion and the things compared",()=>{
  const asked="what identical snack did ron and i discover we'd made when we compared lunchboxes";
  const fits=(s:string)=>consistentIncident(asked)?.(s,eventWords(s));
  const start="ron and i compared lunchboxes and ";
  const end="we'd made the same snack";
  expect(fits(start+end)).toBe(true);
  expect(fits(start+"we'd made the same thing, fruit salad")).toBe(true);
  for (const account of [
    "eli and i compared lunchboxes and "+end,
    "ron and i compared lunchboxes and we almost made the same snack",
    "ron and i compared notes near our lunchboxes and "+end,
    "i told ron about our lunchboxes and "+end,
    start+"we hadn't made the same snack",
    start+"we had the same snack box",
    start+"we had bought the same thing, blue tape",
    start+"we thought we'd made the same snack",
  ]) expect(fits(account),account).toBe(false);
});

test("an unknown gift can come before or after an occasion without making its recipient another gift",()=>{
  for(const ask of ["what i gave a friend after the concert","which book we lent raya before class",
    "what i sent the team after practice"])
    expect(consistentIncident(ask),ask).toBeUndefined();
  const q="what i left in my bag when i bought tea before coffee";
  const other="i bought coffee before tea and left a notebook in my bag";
  expect(consistentIncident(q)?.(other,eventWords(other))).toBe(false);
});

for (const [query,other,answer,partial] of examples) {
  test("an opposing detail cannot fill in for the answer to "+query,async()=>{
    const f=companionFixture();
    const put=(id:string,day:number,text:string)=>{
      const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    };
    const read=async(found:boolean,options={})=>{
      const packet=await f.recall(query,at(15),{valid_at:undefined,companion_details:true,unverified_speaker:false,...options});
      expect(packet.companion?.recollections?.map(row=>row.source.event_id)??[]).toEqual(found?["answer"]:[]);
      expect(packet.agent_context).not.toContain(other);
      if (partial) expect(packet.agent_context).not.toContain(partial);
      if (found) expect(packet.agent_context).toContain(answer);
      else expect(packet.agent_context).not.toContain(answer);
    };
    const check=async(found:boolean)=>{
      await read(found);
      const offered:string[]=[];
      f.memory.reader={enabled:()=>true,async score(request){
        offered.push(...request.texts);
        return request.texts.map(()=>20);
      }};
      await read(found);
      expect(offered).not.toContain(other);
      if (partial) expect(offered).not.toContain(partial);
      if (!found) expect(offered).not.toContain(answer);
      f.memory.reader=undefined;
    };
    try {
      put("other",5,other);
      if (partial) put("partial",4,partial);
      await check(false);
      put("answer",3,answer);
      await check(true);
      await read(false,{valid_at:at(2)});
      await read(false,{recorded_at:"2000-01-01T00:00:00.000Z"});
      await read(false,{withhold_history:true});
      await read(false,{companion_details:false});
      await read(false,{conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true});
      f.remove("answer");
      await check(false);
      await read(false,{valid_at:at(4)});
    } finally {f.store.close();}
  });
}

test("a contrary result can answer a yes/no question but cannot explain how the opposite happened",async()=>{
  for (const [verb,account] of [
    ["win","I lost the relay at the sports festival and got a ribbon."],
    ["lose","I won the relay at the sports festival and got a trophy."],
  ]) {
    const f=companionFixture();
    const read=async(prefix:string)=>{
      const q=prefix+" I "+verb+" the relay at the sports festival?";
      const packet=await f.recall(q,at(10),{valid_at:undefined,companion_details:true,unverified_speaker:false});
      return packet.companion?.recollections?.map(row=>row.source.event_id)??[];
    };
    try {
      const {decision,e}=f.seed("result",at(3),account,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(await read("Did")).toEqual(["result"]);
      expect(await read("How did")).toEqual([]);
      const offered:string[]=[];
      f.memory.reader={enabled:()=>true,async score(request){
        offered.push(...request.texts);
        return request.texts.map(()=>20);
      }};
      expect(await read("How did")).toEqual([]);
      expect(offered).toEqual([]);
      expect(await read("Did")).toEqual(["result"]);
      f.remove("result");
      expect(await read("Did")).toEqual([]);
    } finally {f.store.close();}
  }
});

test("compare the same two items, stage, participant or object",()=>{
  const fits=(q:string,line:string)=>(consistentIncident(q)?.(line,eventWords(line))??true) &&
    eventAgreement(q,new Set())(line,eventWords(line),line);
  const bought="what did i drop when i bought cotton before wool";
  expect(fits(bought,"i bought the wool after the cotton")).toBe(true);
  expect(fits(bought,"i bought wool before cotton")).toBe(false);
  expect(fits(bought,"i bought wool and then cotton")).toBe(false);
  expect(fits(bought,"i bought cotton after wool")).toBe(false);
  expect(fits(bought,"i bought wool before silk")).toBe(false);
  expect(fits(bought,"i bought cotton first, then wool")).toBe(true);
  expect(fits(bought,"i purchased cotton before wool")).toBe(true);
  expect(fits(bought,"i dropped a bag while my aunt bought cotton before wool")).toBe(false);
  const race="what did i see on lap two of the race";
  expect(fits(race,"i saw a fox on the second lap and a hare on the third lap")).toBe(true);
  expect(fits(race,"i saw a fox on lap 2 during the first race")).toBe(true);
  expect(fits(race,"i saw two foxes on lap three")).toBe(false);
  expect(fits(race,"i finished my first lap two minutes late")).toBe(false);
  expect(fits(race,"i was on my 3rd lap, two minutes ahead")).toBe(false);
  expect(fits(race,"i saw it the second time around")).toBe(true);
  expect(fits(race,"i saw a fox beside the second bend of the race")).toBe(false);
  expect(fits("what was in that one","the parcel held a card")).toBe(true);
  expect(fits("what did i make before trying one of the pears","i made tea before tasting a pear")).toBe(true);
  expect(fits("did i win the race","i lost the race")).toBe(true);
  expect(fits("how did i win the race","i lost the race")).toBe(false);
  expect(fits("did i break my watch on lap two","i broke my watch on lap one")).toBe(true);
  const game="what did i buy after winning the chess match";
  expect(fits(game,"i won the chess match and my friend lost the chess match")).toBe(true);
  expect(fits(game,"i lost the draw and won the chess match")).toBe(true);
  expect(fits(game,"i lost the match")).toBe(false);
  expect(fits(game,"my opponent won the chess match")).toBe(false);
  expect(fits("what did i do after losing my ticket","i could not find my ticket so i walked")).toBe(true);
  const place="who helped me paint the new shed";
  expect(fits(place,"i painted the old gate and the new shed")).toBe(true);
  expect(fits(place,"i painted the old shed and the new gate")).toBe(false);
  const bag="what did i find in my gray bag";
  expect(fits(bag,"i found a coin in my navy bag")).toBe(false);
  expect(fits(bag,"i found a coin in my grey bag")).toBe(true);
  expect(fits("what did i find in my dark blue bag","i found a coin in my navy bag")).toBe(true);
  const trim="why did i trim my yellow curtain in blue";
  expect(fits(trim,"i trimmed my curtain in blue")).toBe(false);
  expect(fits(trim,"i shortened my yellow curtain")).toBe(false);
});
