import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import type {ReadRequest} from "../src/companion-reader.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

type Fixture=ReturnType<typeof companionFixture>;
const options={unverified_speaker:false,companion_details:true};
function add(f:Fixture,key:string,day:number,text:string,revision=1) {
  const {decision,e}=f.seed(key,at(day),text,{predicate:"personal_moment"},{revision});
  expect(companionEpisodeAllowed(decision,e),text).toBe(true);
}
const ids=async(f:Fixture,query:string,day?:number)=>{
  const p=await f.recall(query,at(day??20),{...options,...(day===undefined ? {valid_at:undefined} : {})});
  expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
  const sources=p.companion?.recollections??[];
  if (sources.length) expect(p.agent_context).toContain("The user told you");
  return sources.map(row=>row.source.event_id);
};

test("receiving a keepsake cannot replace its location before, during or after an edit",async()=>{
  const f=companionFixture();
  const receipt="We lost our cat yesterday. The vet gave me an envelope with a clipping of her fur.";
  const query="Where did I put the envelope of fur?";
  const offered:string[]=[];
  // Only comparison is a test double. A high score must not authorize an
  // unrelated account or send it for comparison after a withdrawal.
  const review={enabled:()=>true,score:async({texts}:ReadRequest)=>{
    offered.push(...texts);
    return texts.map(t=>t===receipt?40:20);
  }};
  try {
    add(f,"receipt",1,receipt);
    add(f,"storage",6,"I put the envelope of fur in a box of old pictures.");
    expect(await ids(f,query,3)).toEqual([]);
    expect(await ids(f,query,7)).toEqual(["storage"]);
    for (const reader of [undefined,review]) {
      f.memory.reader=reader;
      expect(await ids(f,query)).toEqual(["storage"]);
      const guest=await f.recall(query,at(8),{...options,unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"});
      expect(guest.agent_context).not.toContain("pictures");
      expect(guest.companion?.recollections).toBeUndefined();
    }
    add(f,"storage",9,"I tucked the envelope of fur under the photograph album.",2);
    for (const reader of [undefined,review]) {
      f.memory.reader=reader;
      expect(await ids(f,query)).toEqual(["storage"]);
      const p=await f.recall(query,at(12),options);
      expect(p.agent_context).toContain("album");
      expect(p.agent_context).not.toContain("pictures");
    }
    f.remove("storage",3);
    for (const reader of [review,undefined]) {
      f.memory.reader=reader;
      for (const day of [undefined,3,8,12,32]) expect(await ids(f,query,day)).toEqual([]);
      const p=await f.recall(query,at(35),options);
      expect(p.agent_context).toBe("");
      expect(p.memories).toEqual([]);
    }
    expect(offered).not.toContain(receipt);
  } finally { f.store.close(); }
});

test("short item names still require a unique speaker, action, object and place",async()=>{
  for (const [query,passage] of [
    ["Where did I hide my key?","I hid my key under a stone by the well."],
    ["Where did I leave my pen?","I left my pen upstairs."],
    ["Where did I put my pin?","I tucked my pin in its case."],
    ["Where do I keep my coin?","I keep my coin between two books."],
  ]) {
    const f=companionFixture();
    try {
      const item=query.split(" ").at(-1)!.slice(0,-1);
      add(f,"answer",2,passage);
      expect(await ids(f,query),query).toEqual(["answer"]);
      add(f,"alternative",4,passage.replace(/ (?:under|upstairs|in|between)\b.*$/," at the station."));
      expect(await ids(f,query),query).toEqual([]);
      f.remove("answer");
      expect(await ids(f,query),query).toEqual(["alternative"]);
      f.remove("alternative");
      add(f,"another",5,"I put a picture of my "+item+" in the cabinet.");
      expect(await ids(f,query),query).toEqual([]);
    } finally { f.store.close(); }
  }
});

test("an adjacent pronoun can identify an item, an uncertain action or another item cannot",async()=>{
  const f=companionFixture();
  const query="Where did I put my compass?";
  try {
    for (const [i,distractor] of [
      "I remember my compass. I put a good book on my desk.",
      "I left my compass in a hurry to catch the ferry.",
      "I put the compass on Tuesday.",
      "I had my compass and another watch. I put it in the desk.",
      "I went to get my compass. My cousin put it in a paper bag.",
      "I didn't put my compass on the bookshelf.",
      "I wanted to put my compass on the windowsill.",
      "I left a note about my compass in the lecture room.",
    ].entries()) add(f,"decoy"+i,1,distractor);
    expect(await ids(f,query)).toEqual([]);
    add(f,"found",4,"I had my compass at the shop. I left it on the back counter.");
    expect(await ids(f,query)).toEqual(["found"]);
    f.remove("found");
    expect(await ids(f,query)).toEqual([]);
  } finally { f.store.close(); }
});
