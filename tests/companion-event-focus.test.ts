import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";

const owner={companion_details:true,unverified_speaker:false};
type Fixture=ReturnType<typeof companionFixture>;
function tell(f:Fixture,key:string,day:number,text:string) {
  const {decision,e}=f.seed(key,at(day),text,{predicate:"personal_moment"});
  expect(companionEpisodeAllowed(decision,e),text).toBe(true);
}
async function recall(f:Fixture,query:string,context?:string,options={}) {
  const recent_context=context ? [{role:"user",content:context}] : [];
  const result=await f.recall(query,at(40),{...owner,recent_context,...options});
  expect(memoryTokens(result.agent_context!)).toBe(result.tokens_used);
  return result.companion?.recollections?.map(r=>r.source.event_id).sort()??[];
}

async function checkWithdrawal(other:string,target:string,question:string) {
  const f=companionFixture();
  try {
    tell(f,"other",7,other);
    tell(f,"target",20,target);
    expect(await recall(f,question),question).toEqual(["target"]);
    f.remove("target");
    expect(await recall(f,question),question).toEqual([]);
  } finally {f.store.close();}
}

test("details from one outing cannot pull in a second outing with the same person",async()=>{
  for (const [other,target,question] of [
    ["I sang with Agnes in the children's choir and afterwards she made me a paper flag.",
      "I sang with Agnes in the senior choir and afterwards she made me an apple tart.",
      "What did Agnes make me after the senior choir?"],
    ["I met Orson at the temple before the holiday. I gave a small trumpet as a present.",
      "I dropped my trumpet before the meeting. Orson turned it upside down and put it next to the exit.",
      "I dropped my trumpet before the meeting. What did Orson do?"],
    ["I asked Nina what she'd like for the festival. She said she'd come only if she could bring the compass.",
      "I stayed after the festival with Nina. She came straight back to admit she had hidden the compass.",
      "After the festival, what did Nina come back to tell me?"],
  ]) await checkWithdrawal(other,target,question);
});

test("a follow-up can point to the event without inviting stories from the same circle",async()=>{
  const f=companionFixture();
  try {
    tell(f,"side",2,"I had to hide during the carnival. Carla held my bent music stand like a trophy and led a cheer. My compass fell as I ran.");
    tell(f,"cover",22,"I covered for a missing player at the school banquet. Carla wrote a note on the back of my music and hid it in the compass.");
    const prior="I was thinking about how Carla thanked me when I stood in at the school banquet.";
    const query="What did Carla do that suited both your view and mine?";
    expect(await recall(f,query,prior)).toEqual(["cover"]);
    expect(await recall(f,query,prior,{companion_details:false})).toEqual([]);
    expect(await recall(f,query,prior,{unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"})).toEqual([]);
    f.remove("cover");
    expect(await recall(f,query,prior)).toEqual([]);
  } finally {f.store.close();}
});

test("names and duties need evidence of the requested role, even after withdrawal",async()=>{
  for (const [other,target,question] of [
    ["I got to the art fair late. My brother signed us in and pointed me to the gallery.",
      "I signed the art fair entries as Little Cloud, my stage name.",
      "Which name did I use at the art fair?"],
    ["I started work late on the day of the accident at the paper mill. Nobody would meet my eye.",
      "My job at the paper mill is to teach apprentices how to use the rollers.",
      "What was my role at the paper mill?"],
  ]) await checkWithdrawal(other,target,question);
});

test("a question about change can mean a detail of one memory or an explicit comparison",async()=>{
  const f=companionFixture();
  try {
    tell(f,"early",2,"I met Lena at the station before the exam. We opened a parcel together. I gave a small journal as a thank-you present.");
    tell(f,"current",22,"I dropped my journal at the garden a little before the hearing. Lena turned it upside down and put it next to the exit.");
    const query="What was different about my journal when Lena was in the garden?";
    expect(await recall(f,query)).toEqual(["current"]);
    f.remove("current");
    expect(await recall(f,query)).toEqual([]);
    tell(f,"planting",11,"I finished my first year of classes at the train depot and planted a lime tree in the yard.");
    tell(f,"move",39,"I moved my lime tree to the terrace. My brother still won't believe it grew so tall.");
    expect(await recall(f,"That lime tree keeps moving. Where was it at the start and where have I put it now?"))
      .toEqual(["move","planting"]);
  } finally {f.store.close();}
});
