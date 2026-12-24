import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const cases=[
  ["a stated age for this event",
    "How old was I when I learned to sail the dinghy at the reservoir?",
    "I learned to sail at the reservoir. My aunt took two pictures.",
    "I was eleven when I learned to swim at the town pool.",
    "I learned to sail the dinghy at the reservoir just after I turned fourteen."],
  ["an age reported in the same account",
    "How old was Mina when I taught her to play blitz chess?",
    "I taught Mina to play chess. She gave me one picture.",
    "I met Mina when I was nine and we used to go to the park.",
    "I taught Mina to play blitz chess. She told me “I just turned eleven.”"],
  ["the year of an event",
    "What year did I cut the ribbon at the swimming pool ceremony?",
    "I cut the ribbon at the swimming pool. I still have the scissors.",
    "I used to swim at the indoor pool back in 1996.",
    "I cut the ribbon at the swimming pool ceremony in 2012."],
  ["an approximate age even for a unique first trip",
    "How old was I on my first camping trip to the canyon?",
    "I found a giant slug on my first camping trip in 2009.",
    "I was nine when we took the ferry to the island.",
    "I was a teenager on my first camping trip to the canyon."],
  ["a relative year for the purchase",
    "What year did I buy my motorcycle from the local dealer?",
    "I was nineteen when I bought my motorcycle.",
    "I saw the dealer at a charity auction in 1987.",
    "I bought my motorcycle from the local dealer the year I graduated."],
  ["an object and a participant",
    "What did Kira notice in my wicker basket when we arrived at the orchard?",
    "I arrived at the orchard with Kira. Kira noticed the dirt in my canvas basket.",
    "I carried a wicker basket to the orchard with Tony. I noticed a grasshopper on the lid.",
    "I arrived at the orchard with Kira. Kira noticed a tiny frog in my wicker basket."],
  ["a whole phrase in a different setting",
    "What went wrong with my rotating sculpture at the exhibition?",
    "I put my painting in the exhibition and saw a rotating toy. I was proud.",
    "I exhibited a rotating sculpture at the gallery the next day.",
    "I took my rotating sculpture to the exhibition. The motor broke."],
  ["the order of events",
    "Why did I look for Leo's flask before setting off from the mountain lodge?",
    "I looked for Leo's flask after our hike from the mountain lodge. I was worried it fell in the snow.",
    "I looked for my own flask before the hike from the mountain lodge. Leo helped me find it.",
    "I looked for Leo's flask before setting off from the mountain lodge to refill it."],
  ["who taught whom",
    "How did Jae teach me to fix the loom before the class at the studio?",
    "I showed Jae how to steady the loom at the textile studio. I explained how my teacher taught me to slow the shuttle.",
    "I showed Jae how to steady the loom during an outdoor lesson. I brought my tools.",
    "At the textile studio Jae taught me to fix the loom before the class by replacing a pin. I felt much safer."],
  ["the intended recipient",
    "What did Lina suggest when I sent her the booklet intended for Sami at the retreat?",
    "I sent Lina a booklet intended for my tutor at the retreat. I included a photograph of Sami.",
    "I sent Sami a booklet intended for our mentor at the retreat. I received a drawing.",
    "I sent Lina a booklet intended for Sami at the retreat. She suggested I include a drawing."],
  ["the requested action",
    "What woke me up on the sofa in my studio on the day of the launch?",
    "I sat on the sofa in my studio on the day of the launch. I was pleased.",
    "I woke up on the sofa in the garage. I heard a buzz.",
    "I woke up on the sofa in my studio on the day of the launch when a vase fell."],
  ["the stated position",
    "Why did I move my painting above eye level in the rooftop gallery?",
    "I moved my painting to eye level in the rooftop gallery. I wanted it to be easier to see.",
    "I left another painting in the gallery. I felt nervous.",
    "I moved my painting above eye level in the rooftop gallery to make space for photographs."],
  ["the other person's object",
    "What did I dig out of Lise's planter once we were done gardening at the cottage?",
    "I helped Lise dig my garden before we left the cottage. I liked the weather.",
    "I joined Lise at the cottage and set up the lawn chairs.",
    "I dug a coin out of Lise's planter once we were done gardening at the cottage."],
  ["a quantified object",
    "Why did I give the cuttings on my desk more filtered water again?",
    "I put the cuttings on my desk under a lamp to dry them. I hated how sticky they were.",
    "I kept pencils on my desk in the summer.",
    "I gave the cuttings on my desk more filtered water again because their roots were dry."],
];
const settings={companion_details:true,unverified_speaker:false};

for (const [label,question,a,b,target] of cases) {
  test("one account must support "+label,async()=>{
    const f=companionFixture();
    const seed=(key:string,text:string,day:number)=>{
      const {e,decision}=f.seed(key,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    };
    const read=async()=>{
      const packet=await f.recall(question,at(10),settings);
      expect(packet.agent_context).not.toContain(a);
      expect(packet.agent_context).not.toContain(b);
      return packet.companion?.recollections?.map(r=>r.source.event_id)??[];
    };
    try {
      seed("one",a,1);
      seed("two",b,2);
      expect(await read()).toEqual([]);
      seed("both",target,3);
      expect(await read()).toEqual(["both"]);
      f.remove("both");
      expect(await read()).toEqual([]);
    } finally { f.store.close(); }
  });
}

test("one supported modifier still distinguishes an event from its neighbours",async()=>{
  const f=companionFixture();
  try {
    const tell=(direction:string,text:string)=>f.seed(direction,at(2),text,{predicate:"personal_moment"});
    tell("western","I took the western shuttle back to the depot. I sat on a bench next to the window.");
    tell("southern","I boarded the southern shuttle back to the depot. I sat on the steps.");
    tell("eastern","I took the eastern shuttle back to the depot. I chose a seat by the door.");
    const read=async(direction:string)=>{
      const packet=await f.recall("Where did I sit on the "+direction+" shuttle back to the depot?",at(10),settings);
      return packet.companion?.recollections?.map(r=>r.source.event_id)??[];
    };
    expect(await read("western")).toEqual(["western"]);
    expect(await read("eastern")).toEqual(["eastern"]);
    f.remove("western");
    expect(await read("western")).toEqual([]);
    expect(await read("southern")).toEqual(["southern"]);
  } finally { f.store.close(); }
});

test("an unrelated mention of a participant leaves single details usable",async()=>{
  const f=companionFixture();
  try {
    f.seed("hike",at(1),"Niko fixed my compass with glue. I borrowed his map on our volcano hike.",{predicate:"personal_moment"});
    f.seed("letter",at(2),"I caught up with Niko and read him a letter.",{predicate:"personal_moment"});
    for (const question of ["How did Niko fix my compass for the geology outing?","What did I borrow from Niko for the geology outing?"]) {
      const packet=await f.recall(question,at(10),settings);
      expect(packet.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["hike"]);
    }
  } finally { f.store.close(); }
});
