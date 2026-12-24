import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const details={companion_details:true,valid_at:undefined,unverified_speaker:false};
function house(){
  const f=companionFixture();
  const tell=(key:string,day:number,text:string,options={})=>{
    const item=f.seed(key,at(day),text,{predicate:"personal_moment"},options);
    expect(companionEpisodeAllowed(item.decision,item.e),text).toBe(true);
    return item;
  };
  const ask=async(q:string,key?:string,options={})=>{
    const p=await f.recall(q,at(20),{...details,...options});
    expect(p.companion?.recollections?.map(a=>a.source.event_id)??[],q).toEqual(key?[key]:[]);
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    if (key) expect(p.companion?.recollections?.[0].via).toBe("event");
    return p;
  };
  return {...f,tell,ask};
}

const routines=[
  ["Where do I usually buy my tea?", "I usually buy my tea from the bakery on Feather Lane.",
    "My friend buys me tea from the hospital.", "I used to buy my tea at the market.", "I stopped buying my tea there."],
  ["What time do I open the shop?", "I open the shop at 06:15.",
    "My sister opens the shop at ten.", "I used to open the shop at noon.", "I never open the shop anymore."],
  ["When do we visit the gallery?", "We visit the gallery on Friday mornings.",
    "I visit the gallery on Monday evenings.", "We visited the gallery on Wednesday.", "Since the move, we no longer visit the gallery."],
  ["Where do I get off the ferry now?", "The bridge has closed. I've switched to the night ferry. I get off at Greenwater.",
    "My cousin takes the ferry. I get off at North Street.", "I used to get off the ferry at the quay.", "I don't take the ferry now."],
  ["What are my typical study hours now?", "My new study hours run from 08:30 to 11:00.",
    "My uncle's study hours are from nine to ten.", "My study hours used to be from noon to three.", "My study hours have changed."],
  ["What are my regular sleeping hours?", "I've shifted my usual sleep to nine at night until five in the morning.",
    "My partner sleeps from nine to six.", "I used to sleep in the afternoon.", "I no longer sleep at those hours."],
] as const;
test("a complete first-person routine survives lookalikes, denials, restorations and deletion",async()=>{
  for (const [q,current,other,old,withdrawn] of routines) {
    const f=house();
    try {
      let calls=0;
      f.memory.reader={enabled:()=>true,async score(){calls++;return [100]}};
      f.tell("old",1,old);
      f.tell("other",2,other);
      await f.ask(q);
      f.tell("current",3,current);
      const p=await f.ask(q,"current");
      expect(p.agent_context).toContain(current);
      expect(p.agent_context).not.toContain(old);
      f.tell("withdrawn",4,withdrawn);
      await f.ask(q);
      f.tell("tied",4,current);
      await f.ask(q);
      f.tell("again",5,current);
      await f.ask(q,"again");
      f.remove("again");
      f.remove("tied");
      await f.ask(q);
      f.remove("withdrawn");
      await f.ask(q,"current");
      f.remove("current");
      await f.ask(q);
      expect(calls).toBe(0);
    }finally{f.store.close()}
  }
});

test("the response needs a place, the right action and a single routine",async()=>{
  const f=house();
  try{
    const q="Where do I board the coach now?";
    for(const [i,text] of [
      "I board the coach at the end of the week.",
      "I board the coach outside the market starting next week.",
      "I board the coach at Harlow only on holidays.",
      "I board the coach outside the midtown hotel or at the station.",
      "I board the coach at the checkpoint. I gave this as an example.",
      "I leave the coach at Harlow.",
      "I board the coach at the depot unless it rains.",
    ].entries()) f.tell("other-"+i,i+1,text);
    await f.ask(q);
    f.tell("one",10,"I board the coach next to the bakery.");
    await f.ask(q,"one");
    f.tell("two",11,"I always board the coach by the river.");
    await f.ask(q);
    f.remove("two");
    await f.ask(q,"one");
    for(let i=0;i<26;i++)f.tell("crowded-"+i,12,"I bought coffee on coach number "+i+".");
    await f.ask(q);
  }finally{f.store.close()}
});

test("routines observe detail permission, the original audience, budget and source completeness",async()=>{
  const f=house();
  try{
    const [q,text]=routines[0];
    const {e}=f.tell("tea",1,text);
    const p=await f.ask(q,"tea");
    await f.ask(q,"tea",{token_budget:p.tokens_used});
    for(const opts of [
      {withhold_history:true},{session_start:true},{reply_style:"listen"},
      {companion_details:false},{unverified_speaker:undefined},{valid_at:at(2)},
      {conversation_scope:"thread"},{conversation_scope:"thread",unverified_speaker:true,thread_id:"guest"},
      {recent_context:[{role:"user",content:"I am sharing my screen."}]},{token_budget:0},{token_budget:1},
    ]) expect((await f.ask(q,undefined,opts)).agent_context).not.toContain(text);
    for(const prefix of ["Translate this question. ","Rae asked, ","For my public post, ","Let's role-play. "])
      await f.ask(prefix+q);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z' WHERE id=?",e.id);
    f.memory.retain();
    await f.ask(q,"tea");
    f.store.run("UPDATE memory_events SET metadata_json=NULL WHERE id=?",e.id);
    await f.ask(q);
  }finally{f.store.close()}
});
