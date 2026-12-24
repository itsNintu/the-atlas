import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";

const cases=[
  ["a shared description from an unrelated event",
   "Why did I mend Hugo's satchel after we arrived?",
   "I met Hugo at the camp. He was polishing a bronze clasp for a sailor's jacket.",
   "I mended Hugo's satchel after we arrived because the leather by the bronze clasp was torn."],
  ["a second visit to the same place",
   "Why did Hugo cover my canoe at the camp?",
   "I met Hugo at the camp. He was polishing a bronze clasp for a sailor's jacket.",
   "I watched Hugo cover my canoe at the camp. He had left a bronze clasp on the deck."],
  ["a different container",
   "Why did Ren catch me putting stamps in his postcard box at the studio?",
   "I saw Ren putting stamps in a glass cabinet at the studio.",
   "I was putting stamps in Ren's postcard box at the studio as a surprise. He caught me."],
  ["the creator of a work",
   "What did I forget on the drawing I made for Aria's exhibition?",
   "Aria drew me in the hallway for a charity exhibition.",
   "I drew the mountains for Aria's exhibition. I forgot to put in the moon."],
  ["the object and its container",
   "Why did Ren catch me putting stamps in his postcard box at the studio?",
   "Ren caught me opening his postcard box at the studio. I was looking for an address.",
   "I was putting stamps in Ren's postcard box at the studio as a surprise. He caught me."],
  ["a change of owner",
   "What did Nora write in her notebook when I arrived?",
   "I arrived at the rehearsal early. Nora wrote a phone number in my music notebook.",
   "I arrived just in time to see Nora write a riddle in her blue notebook."],
  ["two people at the same celebration",
   "What did Omar give me at Leila's graduation?",
   "I went to Omar's graduation with Leila. Omar gave me his cap.",
   "I went to Leila's graduation. Omar gave me a basket of lemons."],
  ["an exact quantity",
   "Where did I take the three parcels after the auction?",
   "I took the parcel to the office after the auction.",
   "I took the three parcels to a locker after the auction."],
  ["a repeated action",
   "Why did I ring the bell twice when the parade arrived?",
   "I rang the bell when the parade arrived, to celebrate the occasion.",
   "I rang the bell twice when the parade arrived so our drummer could start."],
  ["the actor in a time clause",
   "What did Anita do when we saw the lynx?",
   "I sat by the cabin while Anita saw the lynx and ran.",
   "Anita and I saw the lynx from the river. Anita held up a finger and stayed still."],
  ["a joint action",
   "What did Leo bring me when we both got a ticket?",
   "Leo and I waited by the booth. I got a ticket. Leo brought me a tiny trumpet with both hands.",
   "Leo and I both got a ticket. He brought me a map."],
  ["a missing object",
   "What did Julia do when a squirrel stole our lunchbox at the campsite?",
   "I saw Julia laughing at a squirrel in the trees at the campsite.",
   "I warned Julia when the squirrel stole our lunchbox at the campsite. She followed its trail."],
  ["the subject of a possessive question",
   "Whose autograph did I copy when I met Jon?",
   "I met Jon at the shop and copied a recipe for him.",
   "I met Jon and copied his father's autograph onto the calendar."],
  ["an individual action at a shared outing",
   "Where did Ajay find my headphones after the seminar?",
   "Ajay and I shared a table after the seminar. I put my headphones away.",
   "Ajay and I looked for my headphones after the seminar. He found them under a seat."],
  ["a named owner and a named actor",
   "How did Isobel protect my sketchbook at the workshop?",
   "I put my sketchbook next to Isobel's tools at the workshop.",
   "Isobel wrapped my sketchbook in plastic at the workshop."],
  ["the narrator's use of a tool",
   "What did I use to light the tent for Yuki while she fixed the zip?",
   "I sat by the light of a candle in the tent while Yuki fixed the zip.",
   "I lit the tent for Yuki with a torch while she fixed the zip."],
  ["the purpose of a tool",
   "What did I use to open the crate after Rowan arrived?",
   "Rowan arrived with an open crate. I put a tin in it.",
   "After Rowan arrived I used a chisel to open the crate."],
  ["a possession at a familiar place",
   "Why did Cora laugh about her catch at the reservoir with me?",
   "I caught an old boot at the reservoir while Cora laughed.",
   "I was with Cora at the reservoir when she caught a toy fish and laughed."],
  ["the event in a time clause",
   "How did I finish knitting after the generator failed?",
   "I finished knitting on my train journey.",
   "I finished knitting by candlelight after the generator failed."],
  ["an object distinct from the setting",
   "What was Jorge doing when I balanced on the cushions at the circus?",
   "I watched Jorge walk a tightrope at the circus.",
   "I balanced on the cushions at the circus while Jorge juggled."],
  ["a sensory description",
   "What did my pepper stew taste like when Rina tried it?",
   "I let Rina taste my soup. She tried it twice.",
   "I served Rina my pepper stew. She tried it and said it tasted of smoke."],
  ["a missing detail in a choice",
   "Whose scarf did I borrow instead of mine on the hike with Cleo?",
   "I went on a hike with Cleo. I borrowed a jacket.",
   "I borrowed Cleo's scarf on the hike."],
  ["an activity and its setting",
   "Why was Marco limping past me on the hillside trail?",
   "Marco helped me when I limped on the hillside trail.",
   "I saw Marco limping on the hillside trail after twisting an ankle."],
  ["the narrator acting alone",
   "What did I use to unlock the trunk?",
   "I stood by the trunk as someone unlocked it.",
   "I unlocked the trunk with a bent fork."],
  ["a third party acting nearby",
   "Why did Luis smile about his fall at the rink with me?",
   "I saw a stranger fall at the rink. Luis smiled.",
   "Luis fell at the rink and I saw him smile."],
  ["recovering the same object",
   "How did I get my missing compass back?",
   "I put my compass back in a drawer.",
   "I found my missing compass under a sail."],
];

for (const [label,question,other,target] of cases) {
  test("a nearby story cannot replace the requested account of "+label,async()=>{
    const f=companionFixture();
    const read=async(settings={})=>{
      const packet=await f.recall(question,at(20),{
        companion_details:true,unverified_speaker:false,...settings,
      });
      return packet.companion?.recollections?.map(r=>r.source.event_id)??[];
    };
    const tell=(key:string,text:string,day:number)=>{
      const {decision,e}=f.seed(key,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    };
    try{
      tell("other",other,2);
      expect(await read(),question).toEqual([]);
      tell("target",target,4);
      expect(await read(),question).toEqual(["target"]);
      expect(await read({companion_details:false})).toEqual([]);
      expect(await read({unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"})).toEqual([]);
      f.remove("target");
      expect(await read(),question).toEqual([]);
      expect(await read({valid_at:at(8)}),question).toEqual([]);
    }finally{f.store.close();}
  });
}
