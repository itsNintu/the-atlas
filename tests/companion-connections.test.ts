import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";

type Fixture=ReturnType<typeof companionFixture>;
const details={companion_details:true,unverified_speaker:false};
function tell(f:Fixture,key:string,day:number,story:string,options={}) {
  const {decision,e}=f.seed(key,at(day),story,{predicate:"personal_moment"},options);
  expect(companionEpisodeAllowed(decision,e),story).toBe(true);
}
async function sources(f:Fixture,query:string,options={}) {
  const packet=await f.recall(query,at(45),{...details,...options});
  expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
  return packet.companion?.recollections?.map(r=>r.source.event_id).sort()??[];
}

test("erasing a location leaves no second answer through the place or the owner",async()=>{
  const f=companionFixture();
  try {
    tell(f,"place",1,"I rent a narrow greenhouse beside the pier to grow orchids under glass.");
    tell(f,"owner",2,"I visited Rowan. He'd left a red postcard inside a library book for me.");
    tell(f,"keys",3,"I hid a spare key to the greenhouse under the tall orange pot.");
    tell(f,"basket",4,"I tucked a tiny wooden whale inside Rowan's welcome basket.");
    const location="I can't get into the greenhouse. Where did I put the duplicate key?";
    const surprise="What was the surprise I tucked inside Rowan's welcome basket?";
    expect(await sources(f,location)).toEqual(["keys"]);
    expect(await sources(f,surprise)).toEqual(["basket"]);
    f.remove("keys");
    f.remove("basket");
    for(const q of [location,surprise]) {
      const packet=await f.recall(q,at(45),details);
      expect(packet.companion?.recollections,q).toBeUndefined();
      expect(packet.memories).toEqual([]);
      expect(packet.agent_context).toBe("");
    }
  } finally { f.store.close(); }
});

test("a name must belong to the person the question describes",async()=>{
  const f=companionFixture();
  try {
    tell(f,"worker",1,"I crossed a name off Mina's list when the retired silversmith came for her tray.");
    const q="What was the retired silversmith’s name? I'm writing the card now.";
    expect(await sources(f,q)).toEqual([]);
    tell(f,"named",2,"I met the retired silversmith called Suri at the pier. She showed me her tray.");
    expect(await sources(f,q)).toEqual(["named"]);
    f.remove("named");
    expect(await sources(f,q)).toEqual([]);
  } finally { f.store.close(); }
});

test("asking how a detail connects can reach an older scene without unmasking reported speech",async()=>{
  const f=companionFixture();
  try {
    tell(f,"older",1,"My aunt hung a paper crane above the gate. I had folded it on our camping trip.");
    tell(f,"quote",2,"I went to the library. The reader said 'Paper crane, lead us home.'");
    tell(f,"similar",3,"I watched a tall crane carrying paper down to the pier.");
    tell(f,"hidden",4,"I bought a paper crane at the museum on Sunday.",{companion_curation:false});
    for (let i=0;i<26;i++) tell(f,"walk-"+i,i+5,"I walked the dogs through the park past marker "+i+".");
    tell(f,"now",33,"I found the paper crane inside an envelope at the reunion.");
    const question="What did I see at the reunion, and where did the envelope come from?";
    const callback="I still remember that reunion. What was the envelope from and why did I keep it?";
    expect(await sources(f,callback)).toEqual(["now","older"]);
    expect(await sources(f,"What do you remember about the reunion?")).toEqual(["now"]);
    expect(await sources(f,callback,{companion_details:false})).toEqual([]);
    expect(await sources(f,callback,{unverified_speaker:true,thread_id:"empty",conversation_scope:"thread"})).toEqual([]);
    expect(await sources(f,"Please leave my aunt out of it. "+question)).toEqual([]);
    const compact=await f.recall(callback,at(45),details);
    expect(compact.agent_context).toContain("possibility");
    expect(await sources(f,callback,{token_budget:compact.tokens_used-1})).toEqual(["now"]);
    tell(f,"another",6,"I put a folded paper crane in the mailbox for the postman.");
    expect(await sources(f,callback)).toEqual(["now"]);
    f.remove("another");
    expect(await sources(f,callback)).toEqual(["now","older"]);
    f.remove("older");
    expect(await sources(f,callback)).toEqual(["now"]);
  } finally { f.store.close(); }
});

test("an explicit comparison needs a distinctive shared term and a bounded pair",async()=>{
  const f=companionFixture();
  try {
    tell(f,"starting",3,"I picked up a brass compass on the way to the harbor.");
    tell(f,"ending",22,"I gave the compass to my son on our hike last spring.");
    const comparison="What changed between the day I found the compass and the day I gave it away?";
    expect(await sources(f,comparison)).toEqual(["ending","starting"]);
    expect(await sources(f,"What do you remember about my compass?")).toEqual([]);
    tell(f,"third",14,"I found the silver compass behind a shelf at the station.");
    expect(await sources(f,comparison)).toEqual([]);
  } finally {f.store.close();}
});

test("two short contrasting quotes must be present in one authorized telling",async()=>{
  const f=companionFixture();
  try {
    const query="There’s a lot between ‘maybe’ and ‘yes’. Do you remember what happened to me there?";
    tell(f,"promise",1,"I waited until closing time. My coach said 'Maybe tomorrow.'");
    tell(f,"answer",2,"I waited on the bench and she answered 'Yes, you can go now.'");
    expect(await sources(f,query)).toEqual([]);
    const story="I brought my shoes to the club. The coach used to say ‘Maybe next year.’ This time she said ‘Yes, join us.’";
    tell(f,"both",4,story);
    expect(await sources(f,query)).toEqual(["both"]);
    expect(await sources(f,query.replace("yes","probably"))).toEqual([]);
    expect(await sources(f,"Please omit the club. "+query)).toEqual([]);
    tell(f,"double",6,"I asked for a turn. My sister said 'Maybe in a minute.' I waited until she said 'Yes, now.'");
    expect(await sources(f,query)).toEqual([]);
    f.remove("both");
    expect(await sources(f,query)).toEqual(["double"]);
  } finally {f.store.close();}
});

test("a reported boundary differs from a live request for discretion",async()=>{
  const f=companionFixture();
  try {
    tell(f,"draft",3,"I read my sister the manuscript. She shook her head at the paragraph about the hedge.");
    const query="I am looking over the manuscript with my sister. What exactly did she ask me to leave out?";
    expect(await sources(f,query)).toEqual(["draft"]);
    for (const q of ["Leave the hedge out. "+query,query+" Omit my sister.","Leave my sister out of the manuscript. What do you remember?"])
      expect(await sources(f,q)).toEqual([]);
  } finally {f.store.close();}
});

test("questions about work and naming need an attributed answer in the right role",async()=>{
  const f=companionFixture();
  try {
    const job="The mechanic thinks I mend clocks for a living. How would you correct him?";
    const name="Did I name you after a poet? Can you remind me how I picked your name?";
    const read=async(q:string)=>(await f.recall(q,at(7),details)).memories.map(m=>m.id);
    const claim={kind:"assertion" as const,subject:"Alex",predicate:"does"};
    f.seed("craft",at(1),"I do model making on weekends.",{...claim,object:"model making"});
    f.seed("other",at(2),"Eli works as a musician for a living.",{...claim,subject:"Eli",object:"music"});
    f.seed("cat",at(3),"I call my cat Pebble.",{...claim,predicate:"calls",object:"the cat Pebble"});
    expect(await read(job)).toEqual([]);
    expect(await read(name)).toEqual([]);
    const real=f.seed("work",at(4),"I do legal translation. It's my day job.",{...claim,object:"legal translation"});
    const address=f.seed("name",at(5),"I call you Lark.",{...claim,predicate:"calls",object:"the assistant Lark"});
    expect(await read(job)).toEqual([real.id]);
    expect(await read(name)).toEqual([address.id]);
  } finally {f.store.close();}
});
