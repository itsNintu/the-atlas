import {expect,test} from "bun:test";
import {companionEpisodeAllowed,privateExcerpt} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const query="Do you remember when my cousin fixed my copper telescope?";
const target="My cousin repaired my copper telescope on the back porch.";
const reverse="I fixed my cousin's copper telescope with a rubber mallet.";

function history() {
  const f=companionFixture();
  let calls=0;
  f.memory.reader={enabled:()=>true,async score(){calls++;return undefined;}};
  const add=(key:string,day:number,text:string)=>{
    const row=f.seed(key,at(day),text,{predicate:"personal_moment"});
    f.worker.validate([row.decision],row.e,f.memory.authorize(f.actor,"wren","write"),[]);
    expect(companionEpisodeAllowed(row.decision,row.e)).toBe(true);
    expect(privateExcerpt(row.decision,row.e)).toBe(text);
    return row;
  };
  const read=async(q=query,options:Record<string,unknown>={})=>{
    const packet=await f.recall(q,at(20),{thread_id:"return",unverified_speaker:false,
      companion_details:true,valid_at:undefined,token_budget:320,...options});
    const text=packet.agent_context??"";
    expect(memoryTokens(text)).toBe(packet.tokens_used);
    expect(packet.tokens_used).toBeLessThanOrEqual(packet.token_budget);
    expect(calls).toBe(0);
    const ids=(packet.companion?.recollections??[]).map(r=>r.source.event_id);
    return {text,ids,packet};
  };
  return {...f,add,read};
}

test("a direct invitation keeps the speaker, owner, complete object and location together after deletion",async()=>{
  for (const [ask,correct,other] of [
    [query,target,reverse],
    ["Do you recall when we opened the garden shed?",
      "We opened the garden shed on Monday.","I opened the garden shed on Friday."],
    ["Can you recall the time I found my pocket compass?",
      "I found my pocket compass inside the drawer.","I found my pocket compass case on a shelf."],
    ["Could you remember when I moved the basket behind the bench?",
      "I moved the basket behind the bench in May.","I moved the bench behind the basket in April."],
    ["Can you remember when we sold the ferry?",
      "We sold the ferry at the festival.","We thought about selling the ferry on Sunday."],
  ]) {
    const f=history();
    try {
      f.add("other",1,other);
      expect((await f.read(ask)).ids,ask).toEqual([]);
      const row=f.add("direct",2,correct);
      const found=await f.read(ask);
      expect(found.ids,ask).toEqual(["direct"]);
      expect(found.packet.companion?.recollections).toMatchObject([{source:{memory_id:row.id,revision:1,role:"user"}}]);
      expect(found.text).toContain(JSON.stringify(correct));
      expect(found.text).not.toContain(other);
      f.remove("direct");
      expect((await f.read(ask)).ids,ask).toEqual([]);
    } finally { f.store.close(); }
  }
});

test("competing statements, denials and an explicit later confirmation retain their source order",async()=>{
  for (const deny of ["My cousin never fixed my copper telescope.",
    "I was mistaken about my cousin fixing my copper telescope."]) {
    const f=history();
    try {
      f.add("direct",2,target);
      f.add("second",3,"My cousin fixed my copper telescope in the workshop.");
      expect((await f.read()).ids).toEqual([]);
      f.remove("second");
      expect((await f.read()).ids).toEqual(["direct"]);
      f.add("denial",4,deny);
      expect((await f.read()).ids).toEqual([]);
      f.add("simultaneous",4,"My cousin fixed my copper telescope in the hallway.");
      expect((await f.read()).ids).toEqual([]);
      f.add("confirmed",5,target);
      expect((await f.read()).ids).toEqual(["confirmed"]);
      f.remove("confirmed");
      expect((await f.read()).ids).toEqual([]);
    } finally { f.store.close(); }
  }
});

test("a neighboring disclosure, an uncertain report or a fictional setting cannot resolve a tie",async()=>{
  for (const text of [target+" She is pregnant.",target+" My father was fired.",target+" I think.",
    "My cousin fixed my copper telescope because he needed money for therapy.",
    "My cousin fixed my copper telescope in the movie.",
    "I imagined my cousin fixed my copper telescope with a saw."]) {
    const f=history();
    try {
      f.add("other",1,reverse);
      f.add("unsafe",2,text);
      expect((await f.read()).ids,text).toEqual([]);
      f.remove("other");
      expect((await f.read()).ids,text).toEqual([]);
    } finally { f.store.close(); }
  }
});

test("an invitation still needs complete evidence, a bounded search and the right audience",async()=>{
  for (const reason of ["clipped","unknown","borrowed","overflow","bystander"]){
    const f=history();
    try {
      const source=f.add("direct",1,target);
      expect((await f.read()).ids).toEqual(["direct"]);
      if (reason==="clipped") f.store.run("UPDATE memory_events SET content=content||? WHERE id=?"," More.".repeat(120),source.e.id);
      if (reason==="unknown") f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE id=?",source.e.id);
      if (reason==="borrowed") f.store.run("UPDATE memory_supports SET excerpt=excerpt||' Extra.' WHERE memory_id=?",source.id);
      if (reason==="overflow") for (let i=0;i<24;i++) f.add("note"+i,2,"I put the copper telescope in carton number "+i+".");
      if (reason==="bystander") f.event("extra","I am visiting.",at(3),{author_id:"guest"});
      expect((await f.read()).ids,reason).toEqual([]);
    } finally { f.store.close(); }
  }
});

test("an invitation cannot expand the budget, audience or current grants",async()=>{
  const f=history();
  try {
    f.add("other",1,reverse);
    f.add("direct",2,target);
    const current=await f.read();
    expect(current.ids).toEqual(["direct"]);
    for (const token_budget of [0,1,12,current.packet.tokens_used-1,current.packet.tokens_used]) {
      const {text,ids}=await f.read(query,{token_budget});
      expect(text.includes(JSON.stringify(target))).toBe(ids.includes("direct"));
      expect(text).not.toContain("rubber mallet");
    }
    for (const options of [{withhold_history:true},{unverified_speaker:undefined},{companion_details:false},
        {conversation_scope:"thread"},{reply_style:"task"},{recent_context:[{role:"user",content:"I am sharing my screen."}]}]) {
      expect((await f.read(query,options)).ids).toEqual([]);
    }
    for (const prefix of ["Translate this. ","Keep my memories out of this. ","Someone is watching my screen. "])
      expect((await f.read(prefix+query)).ids).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(f.read()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally { f.store.close(); }
});

test("a sole direct narrative can include the speaker's reaction but cannot be promoted out of a tie",async()=>{
  const f=history();
  try {
    f.add("narrative",1,"I was thrilled that evening. "+target);
    expect((await f.read()).ids).toEqual(["narrative"]);
    f.add("other",2,reverse);
    expect((await f.read()).ids).toEqual([]);
    f.remove("other");
    expect((await f.read()).ids).toEqual(["narrative"]);
  } finally { f.store.close(); }
});

test("a calendar introduction and a sibling's age description keep a sole direct account distinct",async()=>{
  for (const [ask,actual,foil] of [
    [query,"In 2018, we needed more light, so my cousin fixed my copper telescope on the porch. I felt delighted.",
      "In 2018, we needed more light, so my cousin fixed my copper telescope on the porch. I remember the number 2431."],
    ["Do you remember when I repaired my little brother's blue backpack?",
      "I repaired my younger brother's blue backpack on Tuesday. I was thrilled.",
      "I repaired my older brother's blue backpack on Tuesday. I was thrilled."],
  ]){
    const f=history();
    try {
      f.add("first",1,actual);
      expect((await f.read(ask)).ids,ask).toEqual(["first"]);
      f.remove("first");
      f.add("different",3,foil);
      expect((await f.read(ask)).ids,ask).toEqual([]);
    } finally {f.store.close();}
  }
});
