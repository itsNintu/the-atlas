import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {personalInquiry} from "../src/companion-inquiry.ts";
import type {ReadRequest} from "../src/companion-reader.ts";
import {at,companionFixture} from "./companion-fixture.ts";

type Fixture=ReturnType<typeof companionFixture>;
const owner={companion_details:true,unverified_speaker:false,valid_at:undefined};
function add(f:Fixture,key:string,passage:string,day=2) {
  const {decision,e}=f.seed(key,at(day),passage,{predicate:"personal_moment"});
  expect(companionEpisodeAllowed(decision,e),passage).toBe(true);
}
const ids=async(f:Fixture,query:string,settings={})=>{
  const p=await f.recall(query,at(6),{...owner,...settings});
  return (p.companion?.recollections??[]).map(r=>r.source.event_id);
};

test("an omission belongs to the named object and speaker even after a withdrawal",async()=>{
  const f=companionFixture();
  const queries=["What did I leave out of the pepper soup?","Which ingredient did I leave out of the pepper soup?",
    "What exactly did I leave out of the pepper soup?"];
  const offered:string[]=[];
  // A deliberately uninformative score checks eligibility independently
  // of how well any particular reader can disambiguate the passages.
  const reader={enabled:()=>true,score:async({texts}:ReadRequest)=>{
    offered.push(...texts);
    return texts.map(()=>40);
  }};
  const lead="I made pepper soup for my cousins. ";
  const answer=lead+"I left the salt out of the pepper soup by mistake.";
  try {
    for (const [i,line] of [
      "I left the pepper soup out on the counter.",
      "I left the pepper soup out of reach.",
      "We left the lemon out of the pepper soup.",
      "My cousins left the salt out of the pepper soup.",
      "I wonder whether I left the salt out of the pepper soup.",
      "I didn't leave out the salt.",
      "I left out something.",
      "I left the parsley out of the tomato soup.",
      "I forgot to add it.",
    ].entries()) add(f,"other"+i,lead+line);
    add(f,"answer",answer,4);
    for(const mode of [undefined,reader]){
      f.memory.reader=mode;
      for(const q of queries){
        expect(await ids(f,q),q).toEqual(["answer"]);
        expect(await ids(f,q,{valid_at:at(3)})).toEqual([]);
        expect(await ids(f,q,{unverified_speaker:true,thread_id:"guest",conversation_scope:"thread"})).toEqual([]);
      }
    }
    f.remove("answer");
    for(const mode of [undefined,reader]){
      f.memory.reader=mode;
      for(const q of queries) expect(await ids(f,q)).toEqual([]);
    }
    expect(offered.every(p=>p===answer)).toBe(true);
  } finally { f.store.close(); }
});

test("a past action never cancels an active boundary, quotation or editing task",async()=>{
  const f=companionFixture();
  const query="What did I leave out of the apple pie?";
  try {
    add(f,"pie","I made apple pie. I left the cloves out of the apple pie.");
    expect(await ids(f,query)).toEqual(["pie"]);
    for (const frame of ["Please leave my history out.", "I'm sharing my screen.", "Please keep my story out.",
      "Leave the old stories out, please.", "Don't mention my pie.", "Please translate this."]) {
      for (const q of [frame+" "+query, query+" "+frame]) expect(await ids(f,q),q).toEqual([]);
    }
    for(const q of ["“"+query+"”","My editor asked me, "+query,query.slice(0,-1)+", but leave my name out?",
      "What did I ask you to leave out of the apple pie?","Should I leave out the apple pie?"])
      expect(await ids(f,q),q).toEqual([]);
    expect(personalInquiry("Where did we keep the keepsake when we checked out?")?.past).toBe(true);
  } finally {f.store.close();}
});

test("a title stays with its name and the event's location in either word order",async()=>{
  const f=companionFixture();
  try {
    const query="What did Dr. Li call me when she saw me at the hotel reunion?";
    const recognition="How did I recognize Dr. Li at the hotel reunion?";
    add(f,"speaker","I went to my school reunion at a hotel. Dr. Li spotted me first and called me by my old nickname, Flash.");
    add(f,"other","I went to my school reunion at a hotel. Dr. Roy introduced me to Ms. Li. I recognized Ms. Li by her scarf.");
    add(f,"face","I ran into Dr. Li at the hotel reunion. I recognized Dr. Li from her silver glasses.");
    expect(personalInquiry(query)?.names.has("li")).toBe(true);
    expect(await ids(f,recognition)).toEqual(["face"]);
    f.remove("face");
    expect(await ids(f,recognition)).toEqual([]);
    expect(await ids(f,query)).toEqual(["speaker"]);
    expect(await ids(f,"How did I get the nickname Dr. Li used at the hotel?")).toEqual([]);
    expect(await ids(f,"Please keep this private and leave out my history. "+query)).toEqual([]);
    expect(await ids(f,"Translate this. "+query)).toEqual([]);
    f.remove("speaker");
    expect(await ids(f,query)).toEqual([]);
    for(const title of ["Prof.","Ms.","Mr.","Mx.","Mrs."]) {
      const name=title+" Sánchez";
      const q=personalInquiry("How did I recognize "+name+" at the reunion?");
      expect(q?.names.has("sánchez")).toBe(true);
      expect(q?.setup).toBe("");
    }
  } finally {f.store.close();}
});
