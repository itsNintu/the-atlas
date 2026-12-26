import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {missingAnswerDetail} from "../src/companion-constraints.ts";

// Each contrast preserves the question's surrounding scene, often
// verbatim. Only the first source supplies the requested activity.
const cases=[
  ["Who pulled my umbrella out of the canal during our cycling trip?",
    "Our guide Nia pulled my umbrella out of the canal during our cycling trip.",
    "During our cycling trip I stopped by the canal. My cousin took a photo of her umbrella floating in the water."],
  ["Where did Tim kick the ball to beat me during the school match?",
    "During the school match Tim kicked the ball into the far corner to beat me.",
    "During the school match I played against Tim. I kicked the ball into the near corner to win."],
  ["What did the mechanic hand me as a souvenir after my workshop tour?",
    "The mechanic handed me a wrench as a souvenir after my workshop tour.",
    "After my workshop tour I bought a souvenir from the gift shop."],
  ["What did the toy in my canvas backpack play?",
    "The toy in my canvas backpack played a lullaby.",
    "I found the old toy in my canvas backpack. It still had a battery."],
  ["What bird did we see through the window during our train ride?",
    "We saw a bright red bird through the window during our train ride.",
    "During our train ride we opened the window to get some fresh air."],
  ["Where did I spill purple ink while drawing the town square?",
    "I spilled purple ink on my shoes while drawing the town square.",
    "I used purple ink while drawing the town square. I kept it in a bottle."],
  ["What did my big brother and I use for garden signs behind the barn?",
    "My big brother and I used driftwood for garden signs behind the barn.",
    "Behind the barn my big brother and I planted a vegetable garden. I dug up a metal bucket."],
  ["How did my cousin keep the radio warm during the winter picnic?",
    "My cousin kept the radio warm during the winter picnic with a wool blanket.",
    "During the winter picnic my cousin and I danced to a song on the radio."],
  ["What road sign made me change lanes before the mountain tunnel?",
    "A flashing road sign made me change lanes before the mountain tunnel.",
    "I took a photo of a road sign before the mountain tunnel."],
  ["Why did I leave my hat to draw the crowd at the harvest fair?",
    "I left my hat to draw the crowd at the harvest fair because people liked my act.",
    "I had to leave early at the harvest fair. I was tired."],
  ["What fruits besides apples were on the cart I found behind the market?",
    "On the cart I found behind the market there were apples and pears.",
    "Behind the market I found a cart full of applesauce."],
  ["Which train did I switch to after dropping my bag at central station?",
    "I switched to the coast train after dropping my bag at central station.",
    "I dropped my bag at central station. I waited on the platform and listened to the train announcements."],
  ["What kind of plant did the flower in my sketchbook come from?",
    "The flower in my sketchbook came from a hydrangea plant.",
    "I put a flower in my sketchbook and closed the cover."],
  ["What was my template for the flags at the stall where I painted the stars first?",
    "I used a card as my template for the flags at the stall where I painted the stars first.",
    "I used a box as my template for the flags at the stall where I painted the birds first."],
  ["What was the cat sitting on in my photo from the attic with my new camera?",
    "The cat was sitting on a trunk in my photo from the attic with my new camera.",
    "The cat was sitting on a chair in my photo from the garden with my new camera."],
  ["Why did I struggle to keep up with the drummer while learning to march at the fair?",
    "I struggled to keep up with the drummer while learning to march at the fair because my feet hurt.",
    "I struggled to keep up with the flute while learning to march at the fair because I felt tired."],
  ["What part did I end up liking on my clay vase in art class?",
    "I ended up liking the handle on my clay vase in art class.",
    "I broke the handle on my clay vase in art class."],
  ["What song did the director ask me to sing when I visited the theater?",
    "The director asked me to sing the camp song when I visited the theater.",
    "The director asked me to bring a song book when I visited the theater."],
  ["What was left on the desk after I helped pack the library books?",
    "A wax mark was left on the desk after I helped pack the library books.",
    "I cleaned the desk after I helped pack the library books."],
  ["What was I listening to as the sun came up over the harbor?",
    "I was listening to a flute as the sun came up over the harbor.",
    "I packed my old sketchbook as the sun came up over the harbor."],
  ["Where did I go to let the puppy swim during the heat wave?",
    "I went to the lake to let the puppy swim during the heat wave.",
    "I went to the gym to let the puppy rest during the heat wave."],
];

for (const [i,[q,answer,other]] of cases.entries()) {
  test("the setting alone cannot answer — "+q,async()=>{
    const ask=q.toLowerCase().slice(0,-1);
    expect(missingAnswerDetail(ask,answer)).toBeFalse();
    expect(missingAnswerDetail(ask,other)).toBeTrue();
    for (const reader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("activity-focus-"+i,async({add,ask,forget})=>{
        const put=(key:string,day:number,s:string)=>add(key,day,s,{predicate:"personal_moment"});
        await put("other",1,other);
        await ask("absent",q,"No evidence.");
        await put("answer",2,answer);
        await ask("mixed",q,"The requested event.");
        await forget("answer");
        await ask("removed",q,"No evidence.");
      },false,undefined,reader ? {enabled:()=>true,async score({texts}){
        offered.push(...texts);
        return texts.map(s=>s===answer?80:95);
      }} : undefined);
      for (const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="mixed"?["answer"]:[]);
        expect(row.agent_context).not.toContain(other);
      }
      expect(offered).not.toContain(other);
    }
  });
}
