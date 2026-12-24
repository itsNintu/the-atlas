import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false};
const purpose="I took a picture of my cousin Ella holding a paper crown. I used it to make her laugh.";
const prize="I got a photo of my cousin Ella the day she won the relay. They gave her a paper crown for winning.";
const question="Why is there a paper crown in that snapshot of Ella?";
function archive(){
  const f=companionFixture();
  function add(id:string,passage:string,day:number,options={}) {
    const {e,decision}=f.seed(id,at(day),passage,{predicate:"personal_moment"},options);
    expect(companionEpisodeAllowed(decision,e),passage).toBe(true);
    f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
  }
  const read=async(query=question,settings={})=>{
    const p=await f.recall(query,at(26),{...owner,...settings});
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context??""));
    return {p,ids:p.companion?.recollections?.map(r=>r.source.event_id)??[]};
  };
  return {...f,read,add};
}

test("an object in a named photo may evoke one earlier explanation, with its source",async()=>{
  const f=archive();
  try {
    f.add("namesake",purpose.replace("Ella","Rana"),2);
    f.add("other-object",purpose.replace("paper crown","paper plane"),3);
    expect((await f.read()).ids).toEqual([]);
    f.add("purpose",purpose,7);
    for(const q of [question,"What's that paper crown doing in that photo of Ella?",
        "What's the story behind the paper crown in that picture of Ella?"]) {
      const {ids,p}=await f.read(q);
      expect(ids).toEqual(["purpose"]);
      expect(p.agent_context).toContain(purpose);
      expect(p.companion?.recollections?.[0].via).toBe("association");
    }
    f.add("prize",prize,22);
    expect((await f.read()).ids).toEqual([]);
    expect((await f.read(question,{valid_at:at(15)})).ids).toEqual(["purpose"]);
    f.remove("purpose");
    expect((await f.read()).ids).toEqual(["prize"]);
    expect((await f.read(question,{valid_at:at(15)})).ids).toEqual([]);
    f.remove("prize");
    expect((await f.read()).ids).toEqual([]);
  }finally{f.store.close()}
});

test("a photo reference needs a private, direct request about the same named detail",async()=>{
  const f=archive();
  try{
    f.add("purpose",purpose,2);
    for(const q of [question.replace("that","this"),question.replace("Ella","Rana"),
        question.replace("paper","red"),"Who is Ella?","Can you caption that picture of Ella?",
        "A question for my group. "+question,"“"+question+"”","Proofread this. "+question,
        question+" Send it to my class.",question+" Leave out our history."]) {
      const {p,ids}=await f.read(q);
      expect(ids,q).toEqual([]);
      expect(p.agent_context??"").not.toContain(purpose);
    }
    for(const settings of [{withhold_history:true},{companion_details:false},{token_budget:12},
        {recent_context:[{role:"user",content:"This is a scene in my story."}]},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"}])
      expect((await f.read(question,settings)).ids).toEqual([]);
    expect((await f.read()).ids).toEqual(["purpose"]);
  }finally{f.store.close()}
});

test("a reason in an unrelated sentence or a second person's action cannot explain the photo",async()=>{
  const f=archive();
  try{
    const others=[
      "I took a photo of my cousin Ella with a paper crown. I was late because of a train delay.",
      "I took a picture of my cousin Ella at the show. I used a paper crown to decorate a cake.",
      "I took a photo of my cousin Ella on Saturday. They gave my neighbor a paper crown for winning.",
      "I got a picture of my cousin Ella without a paper crown because it was lost.",
      "I took a photo of my cousin Ella holding a paper crown and Tom wore a mask because of a cold.",
      "I took a photo of my cousin Ella with a paper crown because we won the race. I have a private medical appointment tomorrow.",
    ];
    for(const [n,line] of others.entries()){
      f.add("unrelated-"+n,line,n+2);
      expect((await f.read()).ids,line).toEqual([]);
    }
    f.add("prize",prize,15);
    expect((await f.read()).ids).toEqual(["prize"]);
  }finally{f.store.close()}
});
