import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {at,companionFixture} from "./companion-fixture.ts";

// Each scene has a direct answer, a partial account and a detail
// describing a different object or participant.
const cases=[
 ["What was inside the box my brother carried on the train?",
  "On the train my brother carried a box. Inside the box was a chess set.",
  "My brother carried the box on the train and almost left it there.",
  "My brother carried a box on the train. Inside his bag I found a puzzle."],
 ["What was in the little envelope I found in my old desk?",
  "I found a ticket in a little envelope in my old desk.",
  "I found a little envelope in my old desk with a stamp on the front.",
  "I found a little envelope in my old desk. A photo was in the bottom drawer."],
 ["What was on the banner I hung at the picnic?",
  "I hung a banner at the picnic. The banner read Welcome Home.",
  "I hung the banner at the picnic over the entrance to the park.",
  "I hung the banner at the picnic and read the sign near the entrance."],
 ["What was on the poster I put up at the fair?",
  "I put up a poster at the fair. It showed a picture of a windmill.",
  "I put up the poster at the fair on a rusty fence.",
  "I put up the poster at the fair. A fox was on the banner."],
 ["What caused the power failure while I was at the theater?",
  "A fallen tree caused the power failure while I was at the theater.",
  "There was a power failure while I was at the theater.",
  "There was a power failure at the theater while I waited. A storm caused a delay at the station."],
 ["What made the tear in my tent at the campsite?",
  "A sharp branch made the tear in my tent at the campsite.",
  "I mended the tear in my tent at the campsite.",
  "I saw the tear in my tent at the campsite. A nail made a hole in my boot."],
 ["Whose music did I follow at the festival?",
  "I followed Gloria's music at the festival.",
  "I moved my music stand at the festival.",
  "I carried Eli's music stand at the festival."],
 ["Whose camera did I use at the festival?",
  "I used Graham's camera at the festival.",
  "I put my camera bag in the locker at the festival.",
  "I held Rosa's camera strap during the festival."],
 ["Where did Ari travel for work when I had his dog?",
  "Ari traveled to Vienna for work when I had his dog.",
  "I had Ari's dog while he traveled for work.",
  "I traveled to Oslo for work when Ari had my dog."],
 ["Where did Jane keep my spare ticket before the concert?",
  "Jane kept my spare ticket inside the piano bench before the concert.",
  "Jane carried my spare ticket before the concert.",
  "I kept Jane's spare ticket in a drawer before the concert."],
 ["Where did Hugo write his note when I was at the market?",
  "Hugo wrote his note on a napkin when I was at the market.",
  "Hugo wrote his note when I was at the market.",
  "I wrote a note on a bookmark when Hugo was at the market."],
 ["Where did the porter turn in the scarf I lost at the station?",
  "The porter turned in the scarf I lost at the station at the ticket desk.",
  "I lost my scarf at the station. The porter found it.",
  "I turned in the scarf at the station after the porter lost it."],
 ["What did I need the hammer for at the studio?",
  "At the studio I needed the hammer to hang a frame.",
  "I needed the hammer at the studio.",
  "At the studio I needed a wrench to fix the faucet. I saw the hammer later."],
 ["What was in the picture I displayed at the art fair?",
  "I displayed a picture at the art fair. It showed a flock of cranes.",
  "I displayed a picture at the art fair so my friends could see it.",
  "I displayed a picture at the art fair. The display next to my picture showed a harbor."],
 ["What was in the photograph I found at the station?",
  "I found a photograph of an old tram at the station.",
  "I found a faded photograph at the station.",
  "I found a photograph at the station. It was in a book about old trains."],
 ["What was in the painting I hung in the hallway?",
  "I hung a painting in the hallway. It depicted a row of cottages.",
  "I hung the painting in the hallway near the stairs.",
  "I hung a painting in the hallway. A photo of a ship was above it."],
 ["What did I bake to test the new oven?",
  "I baked a batch of scones to test the new oven.",
  "I tested the new oven and baked something in it.",
  "My cousin baked a loaf to test the new oven. I watched it rise."],
 ["What did we build to protect our seedlings?",
  "To protect our seedlings, we built a wire fence.",
  "We built something to protect our seedlings.",
  "We built a fence to protect our hens. Our seedlings needed protection too."],
 ["What did I use for eyes on the puppet?",
  "I used dried peas for eyes on the puppet.",
  "I sewed the eyes on the puppet after supper.",
  "I used buttons for eyes on the doll. I painted the puppet."],
 ["What did we remove from the wardrobe to get it up the stairs?",
  "We took the doors off the wardrobe to get it up the stairs.",
  "We struggled to get the wardrobe up the stairs.",
  "We removed the shelves from the cupboard to get it up the stairs. The wardrobe was heavier."],
] as const;

for (const [query,answer,partial,other] of cases) {
  test("a missing answer stays missing after withdrawal for "+query,async()=>{
    const f=companionFixture();
    try {
      const add=(key:string,text:string,day:number)=>{
        const {decision,e}=f.seed(key,at(day),text,{predicate:"personal_moment"});
        expect(companionEpisodeAllowed(decision,e),text).toBe(true);
      };
      const offered:string[]=[];
      const compare={enabled:()=>true,async score({texts}:{texts:readonly string[]}) {
        offered.push(...texts);
        return texts.map(s=>s===answer?15:90);
      }};
      const read=async(live:boolean)=>{
        for (const reader of [undefined,compare]) {
          f.memory.reader=reader;
          const p=await f.recall(query,at(15),{valid_at:undefined,unverified_speaker:false,companion_details:true});
          expect(p.companion?.recollections?.map(x=>x.source.event_id)??[]).toEqual(live?["answer"]:[]);
          expect(p.agent_context!.includes(answer)).toBe(live);
          expect(p.agent_context).not.toContain(partial);
          expect(p.agent_context).not.toContain(other);
          expect(offered.filter(s=>s!==answer)).toEqual([]);
        }
      };
      add("partial",partial,5);
      await read(false);
      add("other",other,6);
      await read(false);
      add("answer",answer,4);
      await read(true);
      f.remove("answer");
      await read(false);
      f.remove("partial");
      await read(false);
    } finally {f.store.close()}
  });
}

for (const [query,answer,partial,other] of cases) {
  test("a reader cannot supply an absent detail for "+query,()=>{
    for (const ordinary of [true,false]) {
      expect(passageRelevant(query,answer,ordinary),answer).toBe(true);
      for (const text of [partial,other]) expect(passageRelevant(query,text,ordinary),text).toBe(false);
    }
  });
}

// Keep genuine paraphrases and check nearby claims which can all be
// true in the same story, but don't supply the requested detail.
for (const [query,keep,omit] of [
  [cases[0][0],
    "My brother put a rabbit in the box on the train.",
    "My brother almost put a rabbit in the box on the train."],
  [cases[2][0],
    "I put a painting on the banner I hung at the picnic.",
    "I planned to put a painting on the banner I hung at the picnic."],
  [cases[4][0],
    "Lightning caused the power failure at the theater.",
    "Lightning nearly caused the power failure at the theater."],
  [cases[8][0],
    "Ari went to Berlin for work while I had his dog.",
    "I heard Ari went to Berlin for work while I had his dog."],
  [cases[12][0],
    "I needed the hammer to repair a frame at the studio.",
    "I had to carry the hammer to the studio."],
  [cases[0][0],
    "My brother carried the box on the train. It contained my green scarf.",
    "My brother looked inside the box on the train."],
  [cases[0][0],
    "I saw a rabbit in the box my brother carried on the train.",
    "My brother carried a box on the train. Inside the box was something."],
  [cases[0][0],
    "My brother carried the box on the train and I saw a queen inside the box.",
    "My brother carried a box and a bag on the train. It contained a medal."],
  [cases[1][0],
    "I found a leaf in a tiny envelope in my old desk.",
    "I found a ticket in a book near the little envelope in my old desk."],
  [cases[2][0],
    "I painted a heron on the banner I hung at the picnic.",
    "I hung the banner at the picnic. It had to come down early."],
  [cases[2][0],
    "I hung the banner at the picnic and it showed a red rose.",
    "I hung the banner at the picnic. It said something."],
  [cases[4][0],
    "At the theater the power failure was caused by a lightning strike.",
    "I asked what caused the power failure at the theater."],
  [cases[4][0],
    "I was at the theater when a broken switch triggered a power failure.",
    "I thought an accident caused the power failure at the theater."],
  [cases[5][0],
    "The tear in my tent was caused by a branch at the campsite.",
    "A branch made a tear in my shirt at the campsite. I slept in my tent."],
  [cases[5][0],
    "I saw a branch make a tear in my tent at the campsite.",
    "I made a repair to the tear in my tent at the campsite."],
  ["Whose notebook did I borrow after class?",
    "I used Amal's notebook after class.",
    "I held Amal's notebook cover after class."],
  ["Whose song did I sing during my lesson?",
    "I picked Oona's song instead of my own during my lesson.",
    "I picked Oona's song book during my lesson."],
  [cases[8][0],
    "I had his dog when Ari flew to Berlin for work.",
    "Ari traveled for work while I looked after his dog in Vienna."],
  [cases[8][0],
    "Ari travelled to Oslo for work when I had his dog.",
    "Ari traveled on Monday for work while I had his dog."],
  [cases[9][0],
    "Jane put my spare ticket under a cushion before the concert.",
    "Jane kept my spare ticket and I sat in the car before the concert."],
  [cases[9][0],
    "Jane kept my spare ticket in her jacket before the concert.",
    "Jane kept my spare ticket envelope in a drawer before the concert."],
  [cases[10][0],
    "Hugo scribbled a note on a napkin when I was at the market.",
    "Hugo wrote my note on a paper bag when I was at the market."],
  [cases[10][0],
    "Hugo wrote his note on cardboard when I was at the market.",
    "Hugo wrote his note on purpose when I was at the market."],
  ["Where did Juan write his message when he gave my guitar back?",
    "The guitar I lent Juan last week came back with a message written on wrapping paper.",
    "When Juan gave my guitar back I wrote a message on his calendar."],
  [cases[11][0],
    "I lost my scarf at the station. The porter found it and handed it to the clerk at the ticket desk.",
    "I lost my scarf at the station. The porter handed it to me and I put it in my pocket."],
  [cases[11][0],
    "I lost my scarf at the station. The porter handed it in at the lost property office.",
    "I lost my scarf and my hat at the station. The porter handed it in at the ticket desk."],
  [cases[12][0],
    "I had to use a hammer to secure a painting in my studio.",
    "I needed the hammer for a few minutes at the studio."],
  [cases[12][0],
    "I needed the hammer so I could fix the table at the studio.",
    "I needed the hammer at the studio and I bought a nail to hang a frame."],
  [cases[13][0],
    "I displayed a photo of two bridges at the art fair.",
    "I displayed a photo in a frame of dark oak at the art fair."],
  [cases[13][0],
    "I could see a lighthouse in the snapshot I displayed at the art fair.",
    "I displayed a picture and a sketch at the art fair. It showed a lighthouse."],
  [cases[14][0],
    "In the photo I found at the station there was a woman in a yellow coat.",
    "I found a photo album at the station. It showed a seaside town."],
  [cases[14][0],
    "I found a photo at the station. The photo showed a black cat.",
    "I found a photo at the station. It had a bent corner."],
  [cases[14][0],
    "A black cat was in the photograph I found at the station.",
    "I found a photograph at the station. It showed signs of wear."],
  [cases[14][0],
    "I found a photograph at the station. I could see two deer in the picture.",
    "I found a photograph at the station. It was of poor quality."],
  [cases[16][0],
    "To test the new oven, I baked a plum tart.",
    "To test the new oven I baked all afternoon."],
  [cases[16][0],
    "I tested the new oven by baking a pie.",
    "I bought an oven and baked a cake. The new oven arrived the following week."],
  [cases[16][0],
    "I baked a cake in order to test the new oven.",
    "I baked a cake to test the old oven. I put it near the new oven."],
  [cases[17][0],
    "We built a wire cage to protect our seedlings.",
    "We built a wire cage to protect our seedlings. I made that up."],
  [cases[18][0],
    "For eyes on the puppet, I used two buttons.",
    "I used blue thread for hair on the puppet. It had button eyes."],
  [cases[18][0],
    "I used two buttons as eyes on the puppet.",
    "I used two buttons as eyes on the puppet box."],
  [cases[19][0],
    "To get it up the stairs, we removed a mirror from the wardrobe.",
    "We removed a mirror from the wardrobe door to get it up the stairs."],
  [cases[16][0],
    "I baked a loaf to test the new oven before dinner.",
    "I baked a loaf and set a timer to test the new oven."],
  [cases[16][0],
    "I tested the new oven by baking a tray of biscuits.",
    "I nearly tested the new oven by baking a tray of biscuits."],
  [cases[17][0],
    "We protected our seedlings by building a cold frame.",
    "We built a cold frame to protect our seedlings from frost. I was mistaken."],
  [cases[18][0],
    "I used beads for eyes on the puppet.",
    "I suggested using beads for eyes on the puppet."],
  [cases[19][0],
    "We removed the shelves from the wardrobe to get it up the stairs.",
    "We removed the shelves from the wardrobe to fit the drawers. We needed to get it up the stairs."],
] as const) {
  test("bind the answer to the right event in "+keep,()=>{
    for (const ordinary of [true,false]) {
      expect(passageRelevant(query,keep,ordinary),keep).toBe(true);
      expect(passageRelevant(query,omit,ordinary),omit).toBe(false);
    }
  });
}
