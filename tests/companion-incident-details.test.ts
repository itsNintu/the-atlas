import { expect, test } from "bun:test";
import { at, companionFixture } from "./companion-fixture.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { personalInquiry } from "../src/companion-inquiry.ts";
import { linkedAccounts, singleIncident } from "../src/companion-links.ts";

const cases=[
  ["an object and its setting", "Why did I hide the lantern in the winter garden?",
    "I hid a blanket in the winter garden so nobody would find it.",
    "I hid the lantern in the winter garden to surprise the visitors."],
  ["a new detail of a prior topic", "The jug. How did I feel when I finished it?",
    "I finished a bowl in my pottery class. I felt happy with the shape.",
    "I finished the jug in my pottery class. I was surprised by how light it felt.",
    "I'm thinking of my pottery class."],
  ["a contrasting modifier", "The wool rug. What did I do with it?",
    "I put the cotton rug from our attic outside to dry.",
    "I cleaned the wool rug and took it back to our attic.",
    "I'm thinking of things from our attic."],
  ["an action by the named person", "How did I react while Arlo was juggling at the observatory?",
    "Arlo came to watch me juggling at the observatory. I dropped an orange.",
    "Arlo was juggling at the observatory. I clapped and cheered."],
  ["an owner", "When I had the rehearsal, how did Wynn help on our trip to the pavilion?",
    "I gave Wynn a lift to the pavilion after her rehearsal. We were glad of the help.",
    "Wynn drove me to the pavilion for my rehearsal. We were early for the trip."],
  ["a loan in the requested direction", "What did I find in the atlas I borrowed from Tara?",
    "I lent Tara an atlas. I found a slip of paper on the desk afterwards.",
    "I borrowed Tara's atlas and found a purple feather between the pages."],
  ["a shared activity", "How did we find each other when Hugo and I visited the aquarium?",
    "I waited for Hugo at the aquarium. I went in alone.",
    "Hugo and I visited the aquarium. We found each other near the penguins."],
  ["a count", "What happened when I took both flasks to the museum workshop?",
    "I took a flask to the museum workshop. The lid came loose in my bag.",
    "I took both flasks to the museum workshop. I shared some tea."],
  ["a route", "How did I feel on the way from the marina to the auditorium?",
    "I walked from the auditorium to the marina in the rain. I felt miserable.",
    "I ran from the marina to the auditorium. I felt relieved to arrive early."],
  ["a setting between two places", "How did I relax on the tram between the harbor and the studio?",
    "I walked between the harbor and the studio with a friend.",
    "I rode the tram between the harbor and the studio. I listened to jazz."],
  ["a fresh question on a new subject", "What did I find in the old copper kettle?",
    "I brought home a souvenir from a boat tour last Sunday.",
    "I found a golden coin in the old copper kettle.",
    "I'm thinking about my boat tour last Sunday."],
  ["separate objects with the same modifier", "What did Maia leave in my green satchel?",
    "I saw Theo leave a pair of sunglasses in the pocket of his green coat.",
    "Maia left a map in my satchel. I lingered to see their green canoe go past."],
] as const;

for (const [label,query,other,target,prior] of cases) {
  test("require evidence of "+label+" even after withdrawal",async()=>{
    const f=companionFixture();
    const read=async()=>{
      const packet=await f.recall(query,at(9),{companion_details:true,unverified_speaker:false,
        recent_context:prior ? [{role:"user",content:prior}] : []});
      expect(packet.agent_context).not.toContain(other);
      return packet.companion?.recollections?.map(r=>r.source.event_id)??[];
    };
    const add=(key:string,text:string,day:number)=>{
      const {decision,e}=f.seed(key,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    };
    try {
      add("other",other,4);
      expect(await read()).toEqual([]);
      add("target",target,2);
      expect(await read()).toEqual(["target"]);
      f.remove("target");
      expect(await read()).toEqual([]);
    } finally { f.store.close(); }
  });
}

test("a tie can distinguish owners of the same item but cannot join partial accounts",()=>{
  const match=(question:string,...lines:string[])=>{
    const q=personalInquiry(question)!;
    const rows=lines.map((passage,i)=>({passage,similarity:0,source:{occurred_at:at(5-i)}}));
    return linkedAccounts(q,rows,r=>r.passage,1,singleIncident(q,[])).map(r=>r.passage);
  };
  const query="Where did I leave Lou's harp after the recital?";
  const mine="i left my harp with lou after the recital";
  const theirs="i helped lou store his harp in the cellar after the recital";
  expect(match(query,mine,theirs)).toEqual([theirs]);
  expect(match(query,theirs,mine)).toEqual([theirs]);
  expect(match(query,mine)).toEqual([]);
  expect(match(query,theirs,"i put his harp by the door for lou after the recital")).toEqual([]);
  const partial="What did Lou paint on the kite she put in my banner display, and where did we end up?";
  expect(match(partial,"i saw lou paint a plate","i handed lou a kite")).toEqual([]);
  expect(match(partial,"i handed lou a kite","i saw lou paint a plate")).toEqual([]);
});
