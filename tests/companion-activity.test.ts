import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {memoryTokens} from "../src/memory.ts";

const owner={valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220};
const scarf="Who did I give my red scarf to?";
const cases=[
  [scarf,"I gave my red scarf and coat to Nora.",
    "I packed my red scarf and a necklace. I gave it to Leo.",
    "I folded my red scarf and gave the blue scarf to Leo."],
  ["Who did I lend my rain jacket to for the evening race?",
    "I let the marshal use my rain jacket for the evening race.",
    "I lent my rain jacket to somebody for the evening race.",
    "I packed my rain jacket for the evening race and lent my boots to Sue."],
  ["After the recital, who did I give the last box of ribbons to?",
    "I gave the pianist the last box of ribbons after the recital.",
    "I gave away the last box of ribbons after the recital and went home.",
    "I gave Mike the last box of tissues after the recital. A box of ribbons was on the floor."],
  ["What did I buy at the winter market?","I went to the winter market and bought a silver ring.",
    "I wandered around the winter market.","I found a receipt at the winter market."],
  ["What souvenir did I buy at the riverside winter market?",
    "I went to the riverside winter market and bought a silver ring.",
    "I paid to enter the riverside winter market.","I got lost at the riverside winter market."],
] as const;

for (const [query,answer,partial,other] of cases) {
  test("keep the detail with the right action for "+query,async()=>{
    const f=companionFixture();
    try {
      const add=(id:string,s:string,day:number)=>{
        const {decision,e}=f.seed(id,at(day),s,{predicate:"personal_moment"});
        expect(companionEpisodeAllowed(decision,e),s).toBe(true);
      };
      const read=async(hit=false,extra={})=>{
        const p=await f.recall(query,at(20),{...owner,...extra});
        expect(p.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(hit?["answer"]:[]);
        expect(p.agent_context!.includes(answer)).toBe(hit);
        expect(p.agent_context).not.toContain(partial);
        expect(p.agent_context).not.toContain(other);
        expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
      };
      const check=async(hit=false)=>{
        await read(hit);
        const offered:string[]=[];
        f.memory.reader={enabled:()=>true,async score(r){
          offered.push(...r.texts);
          return r.texts.map(s=>s===answer?18:30);
        }};
        await read(hit);
        expect(offered.every(t=>t===answer)).toBe(true);
        f.memory.reader=undefined;
      };
      add("partial",partial,3);
      await check();
      add("other",other,9);
      await check();
      add("answer",answer,5);
      await check(true);
      await read(false,{token_budget:1});
      await read(false,{companion_details:false});
      await read(false,{withhold_history:true});
      await read(false,{unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"});
      f.remove("answer");
      await check();
      f.remove("partial");
      await check();
    } finally {f.store.close()}
  });
}

test("a transfer needs the right person, object and direction in the same account",()=>{
  for (const text of [
    "I gave Carmen my red scarf.","I gave my red scarf back to Carmen.",
    "I had given my red scarf to Carmen.","I gave Carmen and Hugo my red scarf.",
    "I wrapped my red scarf and gave it to the guide.","Carmen got my red scarf from me.",
    "I gave my red scarf to another volunteer named Carmen.",
  ]) expect(passageRelevant(scarf,text),text).toBe(true);
  for (const text of [
    "I gave my red scarf to her.","I gave my red scarf to either Carmen or Hugo.",
    "I gave my red scarf to Carmen, but I was mistaken.","I gave my red scarf to nobody.",
    "I never gave my red scarf to Carmen.","I gave my red scarf to pay for the ferry.",
    "I saw Hugo give my red scarf to Carmen.","I sold my red scarf to Carmen.",
    "I gave the blue scarf to Carmen.","I gave Carmen a scarf.",
    "I hung my red scarf up and gave my red scarf pin to Carmen.",
    "I packed my red scarf in my blue bag. I gave it to the guide.",
    "I packed my red scarf and my blue scarf. I gave it to the guide.",
    "Carmen took my red scarf from me without asking.",
  ]) expect(passageRelevant(scarf,text),text).toBe(false);
  const friend="Which friend did I give my red scarf to?";
  expect(passageRelevant(friend,"I gave my red scarf to my friend.")).toBe(false);
  expect(passageRelevant(friend,"I gave my red scarf to my best friend.")).toBe(true);
  expect(passageRelevant(friend,"I gave my red scarf to my aunt. My friend was there.")).toBe(false);
});

test("a reported purchase can follow another action or describe an exchange",()=>{
  const query="What did I buy at the winter market?";
  for(const text of [
    "I browsed the winter market, then bought a red scarf.",
    "At the winter market I bought some roasted nuts.",
    "I spent five dollars on a new hat at the winter market.",
    "I got a fine wool scarf for two pounds at the winter market.",
    "I picked up a clay bird for my sister at the winter market.",
    "At the winter market the baker sold me two loaves.",
    "I paid for a bowl at the winter market.",
    "I came home with a plate from the winter market.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for(const text of [
    "I bought something at the winter market.",
    "I paid to get into the winter market.",
    "I paid for entry at the winter market.",
    "I saw a cashier at the winter market and Jo then bought an orange.",
    "I spent two hours on the ice at the winter market.",
    "I picked up my cousin at the winter market.",
    "I got a parking ticket at the winter market.",
    "I went to the winter market and bought a scarf at the summer market.",
    "I asked what they sold me at the winter market.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

test("a delivery address or a purpose alone does not identify a recipient",()=>{
  const ask="Who did I send my birthday card to?";
  for(const text of [
    "I sent my birthday card to her address.",
    "I sent my birthday card to the address on file.",
    "I sent my birthday card to the printer's office.",
    "I sent my birthday card to recycle.",
    "I sent my birthday card to cheer up my cousin Max.",
    "I sent my birthday card to the family home.",
    "I sent my birthday card to him. Sam came by later.",
  ]) expect(passageRelevant(ask,text),text).toBe(false);
});

test("asking who received an item in a reminder preserves the transfer and the occasion",()=>{
  for(const q of [
    "Who did I send my birthday card to after the picnic?",
    "Do you remember who I sent my birthday card to after the picnic?",
    "Can you remind me who I sent my birthday card to after the picnic?",
  ]) {
    expect(passageRelevant(q,"I sent my birthday card to Lucy after the picnic."),q).toBe(true);
    expect(passageRelevant(q,"I sent my birthday card after the picnic."),q).toBe(false);
    expect(passageRelevant(q,"I sent my birthday card to Ali before the picnic."),q).toBe(false);
  }
});

test("recipient checks leave room for paraphrases without combining different items",()=>{
  const query="Who did we hand the boat keys to?";
  for(const text of [
    "We handed the keys for the boat to a mechanic.",
    "We handed a mechanic the keys to our boat.",
    "Our cousin Mei wanted to go sailing, so we handed her the boat keys.",
    "We gave a spare set of keys for the boat to Mario.",
    "Sam asked about using the dinghy. We handed him the keys.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for(const text of [
    "We packed the boat keys and handed the house keys to a mechanic.",
    "We handed our keys to Jo. The boat keys were still in the shed.",
    "We handed the boat keys over and bought a lamp.",
    "We gave a receipt for the boat keys to a mechanic.",
    "We handed a mechanic the cover for our boat keys.",
    "Sam and Mei wanted a turn. We handed her the boat keys.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
  const issue="Who did I send the updated proposal to?";
  expect(passageRelevant(issue,"I sent the original proposal to our treasurer.")).toBe(false);
  expect(passageRelevant(issue,"I sent a revised copy of my proposal to the board.")).toBe(true);
  expect(passageRelevant(issue,"I passed on the proposal and sent a bill to my cousin.")).toBe(false);
});

test("two accounts remain ambiguous and an unresolved follow-up keeps its earlier subject",async()=>{
  const f=companionFixture();
  try {
    const add=(id:string,text:string,day:number)=>f.seed(id,at(day),text,{predicate:"personal_moment"});
    const read=async(q:string,extra={})=>(await f.recall(q,at(12),{...owner,...extra}))
      .companion?.recollections?.map(r=>r.source.event_id)??[];
    add("first","I gave my red scarf to Nora.",3);
    add("second","I gave my red scarf and hat to Jo.",7);
    expect(await read(scarf)).toEqual([]);
    f.remove("second");
    expect(await read(scarf)).toEqual(["first"]);
    expect(await read("Who did I give it to?",{recent_context:[{role:"user",content:"Remember my red scarf?"}]})).toEqual(["first"]);
    f.remove("first");
    expect(await read(scarf)).toEqual([]);
  } finally {f.store.close()}
});

test("an answer can use an irregular verb and omit the category in the question",async()=>{
  for(const [field,verb,report] of [
    ["food","eat","ate roasted chestnuts"],["beverage","drink","drank mulled cider"],
    ["animal","feed","fed a pony"],["language","speak","spoke Spanish"],["item","forget","forgot my coat"],
  ]) {
    const f=companionFixture();
    try {
      const text="I "+report+" at the winter market.";
      f.seed("story",at(2),text,{predicate:"personal_moment"});
      const p=await f.recall("What "+field+" did I "+verb+" at the winter market?",at(12),owner);
      expect(p.agent_context,field).toContain(text);
    } finally {f.store.close()}
  }
});

test("a shared color cannot identify the antecedent of an item",()=>{
 const ask="Who did I hand my red scarf to?";
 for(const thing of ["red scarf","red scarf upon arrival","red scarf last year"]) {
   const text="I packed my "+thing+". I handed it to Violet.";
   expect(passageRelevant(ask,text),text).toBe(true);
 }
 for(const thing of ["red scarf pin","red coat","silver scarf","blue scarf","scarf"]) {
   const text="I packed my "+thing+". I handed it to Violet.";
   expect(passageRelevant(ask,text),text).toBe(false);
 }
});

for (const [q,right,wrong] of [
 ["Which of my cousins did I lend my hedge trimmer to?",
 "I lent my hedge trimmer to my cousin Jo.",
 "I lent my hedge trimmer to my cousin."],
 ["Do you remember which of the ushers I gave my paper ticket to?",
 "I gave the usher Louis my paper ticket.",
 "I gave the usher my paper ticket."],
 ["Which of our neighbors did we give the toddler bed to?",
 "We gave the toddler bed to our next-door neighbor Michelle.",
 "We gave the toddler bed to our neighbor."],
 ["Do you remember which of the organizers I handed my raffle stubs to?",
 "Desmond was one of the organizers. I handed him my raffle ticket stubs and went to get a cup of tea.",
 "I handed my raffle stubs in right before the draw started and held on to the other halves."],
]) {
 test(q,()=>{
 expect(passageRelevant(q,right),right).toBe(true);
 expect(passageRelevant(q,wrong),wrong).toBe(false);
 });
}
