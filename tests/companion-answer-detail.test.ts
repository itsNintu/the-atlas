import {expect, test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {missingAnswerDetail} from "../src/companion-constraints.ts";
import {at, companionFixture} from "./companion-fixture.ts";

const scenes=[
  ["What kind of bread did I bring to the bridge club picnic?",
    "I brought bread to the bridge club picnic. I sliced it at the table.",
    "I brought olive bread to the bridge club picnic. I sliced it at the table."],
  ["What kind of necklace did I find at the airport?",
    "I found a necklace at the airport. I gave it to a security guard.",
    "I found a beaded necklace at the airport. I gave it to a security guard."],
  ["What type of cake did we cut at the party?",
    "We cut the cake at the party. I kept the paper topper.",
    "We cut the wedding cake at the party. I kept the paper topper."],
  ["What sort of bird did I see at the botanical gardens?",
    "I saw a bird at the botanical gardens. I drew the shape in my notebook.",
    "I saw a bird at the botanical gardens. It was a grebe."],
  ["What kind of ring did I find in my winter coat?",
    "I found a ring in my winter coat. I wore it the whole afternoon.",
    "I found a ring with a ruby in my winter coat. I wore it the whole afternoon."],
  ["What colour was my suitcase on the overnight trip?",
    "I lost my suitcase on the overnight trip. I got it back the next day.",
    "I lost my turquoise suitcase on the overnight trip. I got it back the next day."],
  ["What color was the lantern I bought at the night market?",
    "I bought the lantern at the night market. I put it on my desk.",
    "I bought a vermilion lantern at the night market. I put it on my desk."],
  ["Which film did I watch at the community hall?",
    "I watched a film at the community hall. I sat near the entrance.",
    "I watched a film called Wild Roads at the community hall. I sat near the entrance."],
  ["Which novel did I read during my stay in the cottage?",
    "I read a novel during my stay in the cottage. It rained every day.",
    "I read a novel during my stay in the cottage. It was “summer orbit”."],
  ["What was the rabbit I rescued from the garden called?",
    "I rescued the rabbit from the garden. I fed her carrot tops.",
    "I rescued the rabbit from the garden. I named her Buffy."],
  ["What kind of soup did I choose after the pottery workshop?",
    "I decided to order soup after the pottery workshop.",
    "I decided to order lentil soup after the pottery workshop."],
  ["What type of pasta did I enjoy at the family picnic?",
    "I spent the afternoon at the family picnic eating pasta under the elm.",
    "I spent the afternoon at the family picnic eating spinach pasta under the elm."],
  ["What name did my team give the mascot at our annual dinner?",
    "I helped my team choose the mascot at our annual dinner with Nia.",
    "I helped my team choose the mascot Clover at our annual dinner with Nia."],
  ["Which station did I leave from for the cider festival?",
    "I left from the station for the cider festival with a gardener called Gil.",
    "I left from Harbor Station for the cider festival with a gardener called Gil."],
  ["Which tram route did I take across the river after the parade?",
    "After the parade I took the tram across the river with Nia.",
    "After the parade I took tram route 27 across the river with Nia."],
  ["What was the puppy I found by the canal called?",
    "I found a puppy by the canal with my neighbor Ari.",
    "I found a puppy named Spot by the canal with my neighbor Ari."],
] as const;

for (const [query,scene,answer] of scenes) {
  test("a complete account can distinguish a single answer to "+query,async()=>{
    const f=companionFixture();
    const seen:string[]=[];
    const seed=(key:string,day:number,text:string)=>{
      const {decision,e}=f.seed(key,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    };
    const read=async()=>{
      const packet=await f.recall(query,at(10),{valid_at:undefined,companion_details:true,unverified_speaker:false});
      expect(packet.agent_context).not.toContain(scene);
      return packet.companion?.recollections?.map(r=>r.source.event_id)??[];
    };
    const check=async(expected:string[])=>{
      expect(await read()).toEqual(expected);
      // Even a test callback favoring every offered passage must not
      // receive an account that supplies only the setting.
      f.memory.reader={enabled:()=>true,async score(r){seen.push(...r.texts);return r.texts.map(()=>20);}};
      expect(await read()).toEqual(expected);
      expect(seen).not.toContain(scene);
      f.memory.reader=undefined;
    };
    try {
      seed("scene",5,scene);
      await check([]);
      seed("answer",2,answer);
      await check(["answer"]);
      f.remove("answer");
      await check([]);
    } finally {f.store.close();}
  });
}

test("a different actor cannot supply a descriptor for the speaker's own action",async()=>{
  for (const [i,other] of [
    "I brought napkins to the bridge club picnic. Tess brought olive bread.",
    "I helped Pia at the airport. Pia found a beaded necklace.",
    "The caterer cut a vanilla cake at the party. I kept the paper topper.",
  ].entries()) {
    const f=companionFixture();
    const [query,scene]=scenes[i];
    try {
      for (const [day,text] of [scene,other].entries()) {
        const {decision,e}=f.seed("source"+day,at(day+1),text,{predicate:"personal_moment"});
        expect(companionEpisodeAllowed(decision,e)).toBe(true);
      }
      const read=()=>f.state(query,at(10),{valid_at:undefined,companion_details:true,unverified_speaker:false});
      expect((await read()).recollections).toBeUndefined();
      const seen:string[]=[];
      f.memory.reader={enabled:()=>true,async score(r){seen.push(...r.texts);return r.texts.map(()=>20);}};
      expect((await read()).recollections).toBeUndefined();
      expect(seen).toEqual([]);
    } finally {f.store.close();}
  }
});

test("paraphrases and ordinary uses of 'called' do not require a title",()=>{
  for (const [query,text] of [
    ["what kind of dog did i meet in the park","I met a terrier in the park."],
    ["what song did i play at the village concert","I played autumn harvest at the village concert."],
    ["which book did i read on my trip","I read my brother's old field guide during my trip."],
    ["what was the rabbit i found called","I found my rabbit, Marble, under the porch."],
    ["what was i doing when i called the shop","I was writing out a long list when I called the shop."],
    ["what kind of ring did i find, and where was it","I found the ring in a paper bag."],
  ]) expect(missingAnswerDetail(query,text)).toBe(false);
});

test("descriptions and labels belong to the requested item",()=>{
  for (const [query,partial,answer] of [
    ["what kind of oil did i buy at the market",
      "The seller told me to try oil at the market.", "I bought cooking oil at the market."],
    ["what type of desk did i get at the yard sale",
      "It was raining. I got a desk at the yard sale.", "I got a writing desk at the yard sale."],
    ["what kind of tea did i drink at the market",
      "I drank tea at the market. It was crowded and loud.", "I drank tea at the market. It was jasmine."],
    ["what type of soup did i order for lunch",
      "I ordered soup with my friend for lunch.", "I ordered soup with rosemary and beans for lunch."],
    ["what nickname did my coach give me after practice",
      "My coach called me after practice with Ben.", "My coach called me his secret weapon after practice."],
    ["what was the kitten i rescued called",
      "I rescued the kitten with a volunteer called Xia.", "I rescued the kitten. I called her Pepper."],
    ["what name did i give my boat",
      "I gave my boat a name. The previous owner's name was Louis.", "I named my boat little pearl."],
    ["which film did i watch after the town fair",
      "I watched a film after the town fair with a chef named Kira.", "I watched a film called Red Wings after the town fair."],
    ["which town did i visit after the hike",
      "I visited the town with a guide named Petra after the hike.", "I visited Penrith after the hike."],
    ["which station did i leave from for the festival",
      "I shared a taxi for the festival with a baker called Lou.", "I left from Hampstead for the festival."],
    ["which station did i leave from for the festival",
      "I left from the station for the festival at 7.", "I left from the station for the festival. It was called River Bend."],
  ]) {
    expect(missingAnswerDetail(query,partial),partial).toBe(true);
    expect(missingAnswerDetail(query,answer),answer).toBe(false);
  }
});
