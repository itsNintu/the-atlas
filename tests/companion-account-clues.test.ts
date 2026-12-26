import {expect, test} from "bun:test";
import {at, companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";

const cases=[
  ["a qualified object",
    "Why did I need a volunteer during the puppet parade at the fair?",
    "I helped a volunteer ride a puppet horse at the lantern parade at the fair.",
    "During the puppet parade at the fair one string snapped. I asked a volunteer to hold up the head."],
  ["an event with a named time of day",
    "What music did I play on the morning commute by tram?",
    "I played folk music on the tram for the evening commute.",
    "On the tram at sunrise I played the same brass band music for my entire commute."],
  ["ownership of a work",
    "Whose painting did I borrow for the bakery opening?",
    "I painted a sign for the bakery opening.",
    "I borrowed my tutor's painting for the bakery opening."],
  ["work done on an object",
    "Why did I move the roof tiles I replaced?",
    "I moved a stack of roof tiles onto my trailer.",
    "I replaced the roof tiles and moved them into the yard to keep the driveway clear."],
  ["an object returned to someone",
    "Why did I keep the ribbon when I handed it back in Vienna?",
    "In Vienna I handed out tickets at the theatre and each had a green ribbon.",
    "I returned my costume in Vienna but kept the ribbon for my scrapbook."],
  ["a deadline for an action",
    "Why did I sign the form before filing?",
    "I signed a form at the furniture shop before ordering a filing cabinet.",
    "I noticed the blank space on the form just before I filed it. I signed it quickly."],
  ["the intended recipient",
    "What went wrong with the wedding cake I brought Ezra?",
    "Ezra surprised me with a wedding cake. The decoration fell off in my lap.",
    "I made Ezra a wedding cake, but the icing slid off one side."],
  ["two people dividing an activity",
    "How did Noor and I divide the chores at the guesthouse?",
    "I waited for Noor to arrive at the guesthouse and ate alone.",
    "I swept the porch at the guesthouse and left the kitchen for Noor to clean."],
  ["a particular page in a collection",
    "Which page from my illustrated journal made it into the anthology?",
    "I met the editor at the anthology launch.",
    "The page from my illustrated journal with the fox sketch made it into the anthology."],
  ["a count and an action",
    "What determined the order of the dozen samples I sent?",
    "I sent two samples in alphabetical order.",
    "I sent a dozen samples in order of weight."],
  ["a distributive description",
    "Why did I put candles at both ends of the path?",
    "I put a few candles beside the path near my kitchen.",
    "I put candles at each end of the path so visitors could spot the trail."],
  ["a shared spelling variant",
    "Why did I arrange my practice in the courtyard?",
    "I booked the courtyard for a party.",
    "I practised in the courtyard because of the wonderful acoustics."],
  ["a spelling variant outside reported speech",
    "Why did I organize the pantry?",
    "I tidied the pantry and read a postcard. It said “I organised a party.”",
    "I organised the pantry because the shelves were crowded."],
  ["an intended beneficiary",
    "What happened to the bicycle I bought for Noah?",
    "I sold Noah's bicycle to a student.",
    "I bought a bicycle for Noah and found a puncture."],
  ["a participant in a shared outing",
    "What did I do at the reunion with Maya?",
    "I went to the reunion while Maya worked in the studio.",
    "I shared a meal with Maya at the reunion."],
  ["a compound noun corroborated by other words",
    "When the wall paper was damaged, how did I cover the stain for the inspection?",
    "I covered the stain on the floor with a mat before the inspection.",
    "I covered the stain on the wallpaper with a print before the inspection."],
  ["a short verb beside an unrelated stem",
    "Why did I hate moving the cabinet?",
    "I put my hat in the cabinet.",
    "I hated moving the cabinet because the handles cut my hands."],
  ["an ambiguous final letter",
    "Why did I care about the canoe repair?",
    "I loaded the canoe onto my car.",
    "I paid for the canoe repair to keep my uncle's old boat in the family."],
  ["a message in the requested direction",
    "Who told me about our winter trip to Rome?",
    "I told June about our winter trip to Rome.",
    "I was surprised when June told me about our winter trip to Rome."],
  ["a group acting",
    "What did the choir do with my song at the concert?",
    "I performed my song for the choir at the concert.",
    "At the concert the choir repeated my song after the audience applauded."],
  ["a new possession in a recent conversation",
    "What did I write in her notebook?",
    "I found her hat at the hotel reception in Leeds next to a bunch of lilies.",
    "I wrote a new address in her notebook at the hotel reception in Leeds.",
    "I was at a hotel reception in Leeds.", "You found her hat near the lilies."],
  ["joint work on another person's collection",
    "What did we remove from his scrapbook?",
    "I helped a visitor file his mountain postcards at the museum.",
    "I helped a visitor at the museum with his mountain postcards. We took out the torn cover sheet.",
    "I helped a visitor at the museum.", "You were sorting postcards from a mountain trip."],
  ["a qualified follow-up",
    "What did I write on the board?",
    "I wrote a note on a board for the volunteers at the garden centre.",
    "I taught a geometry class at the garden centre in Lisbon. I wrote the rules for triangles on the blackboard.",
    "I taught a geometry class at the garden centre in Lisbon.", "That was your lesson on triangles."],
] as const;

for (const [label,query,other,story,prior,reply] of cases) {
  test("a single account needs evidence of "+label+" before and after withdrawal",async()=>{
    const f=companionFixture();
    const ask=async(settings={})=>{
      const packet=await f.recall(query,at(11),{
        companion_details:true,unverified_speaker:false,
        recent_context:prior ? [{role:"user",content:prior},{role:"assistant",content:reply}] : [],
        ...settings,
      });
      expect(packet.agent_context).not.toContain(other);
      return packet.companion?.recollections?.map(r=>r.source.event_id)??[];
    };
    const tell=(id:string,text:string,day:number)=>{
      const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e),text).toBe(true);
    };
    try {
      tell("neighbor",other,3);
      expect(await ask()).toEqual([]);
      tell("account",story,6);
      expect(await ask()).toEqual(["account"]);
      expect(await ask({companion_details:false})).toEqual([]);
      expect(await ask({unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"})).toEqual([]);
      expect(await ask({valid_at:at(4)})).toEqual([]);
      f.remove("account");
      expect(await ask()).toEqual([]);
    } finally { f.store.close(); }
  });
}

test("a spelling variant is an association and cannot break a tie by date",async()=>{
  const f=companionFixture();
  const read=async()=>{
    const packet=await f.recall("Why did I organize the pantry?",at(10),{
      companion_details:true,unverified_speaker:false,
    });
    return packet.companion?.recollections?.map(r=>[r.source.event_id,r.via])??[];
  };
  try {
    f.seed("a",at(3),"I organised the pantry because we were moving.",{predicate:"personal_moment"});
    expect(await read()).toEqual([["a","association"]]);
    f.seed("b",at(5),"I organised the pantry to free up space.",{predicate:"personal_moment"});
    expect(await read()).toEqual([]);
    f.remove("a");
    expect(await read()).toEqual([["b","association"]]);
  } finally { f.store.close(); }
});
