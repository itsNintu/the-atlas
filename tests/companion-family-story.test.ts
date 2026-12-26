import { expect, test } from "bun:test";
import { at, companionFixture } from "./companion-fixture.ts";
import { memoryTokens } from "../src/memory.ts";

const question="Did my sister actually ask me to clear the barn in that note?";
const letter="I got a parcel from Priya. The note inside asked who would clear the barn first.";
const introduction="Priya is my older sister.";
const read={unverified_speaker:false,companion_details:true,token_budget:300};

function familyStory(account=letter,relation=introduction) {
  const f=companionFixture();
  const person=f.seed("person",at(2),relation,{kind:"assertion",subject:"Alex",predicate:"older_sister",object:"Priya"});
  const note=f.seed("note",at(4),account,{predicate:"personal_moment"});
  const ask=(query=question,extra={},day=10)=>f.recall(query,at(day),{...read,...extra});
  return {...f,person,note,ask};
}

test("a direct introduction and a matching letter travel together or neither fits",async()=>{
  const f=familyStory();
  try {
    const packet=await f.ask();
    expect(packet.memories.map(m=>m.id)).toEqual([f.person.id]);
    expect(packet.companion!.recollections).toMatchObject([{via:"association",source:{memory_id:f.note.id}}]);
    expect(packet.agent_context).toContain(letter);
    expect(packet.agent_context).toContain("older_sister");
    expect(packet.agent_context).toContain("possibility");
    expect(memoryTokens(packet.agent_context!)).toBe(packet.tokens_used);
    for (const token_budget of [0,1,15,30,packet.tokens_used-1,packet.tokens_used]) {
      const p=await f.ask(question,{token_budget});
      expect(p.agent_context).toBe(token_budget<packet.tokens_used ? "" : packet.agent_context);
    }
    for (const day of [1,2,3]) expect((await f.ask(question,{},day)).agent_context).toBe("");
    for (const query of [
      question.replace("my sister","my younger sister"),question.replace("sister","aunt"),
      question.replace("barn","kitchen").replace("note","message"),
      "I am sharing my screen. "+question,"Translate “"+question+"”","Leave my family out. "+question,
    ]) expect((await f.ask(query)).agent_context,query).not.toMatch(/Priya|parcel|sister/i);
    const guest=await f.ask(question,{thread_id:"visitor",conversation_scope:"thread",unverified_speaker:true});
    expect(guest.agent_context).toBe("");
    expect((await f.ask(question,{companion_details:false})).companion?.recollections).toBeUndefined();
    f.remove("person");
    expect((await f.ask()).agent_context).toBe("");
  } finally { f.store.close(); }
});

test("a shared name, similar scene or reversed direction does not identify a relative",async()=>{
  for (const account of [
    "I got a parcel from Priyanka. The note inside asked who would clear the barn first.",
    "I got a parcel from Priya Jones. The note inside asked who would clear the barn first.",
    "I got a parcel from my cousin Priya. The note inside asked who would clear the barn first.",
    "I gave Priya a handwritten note asking her to clear the barn.",
    "I was at the barn with Priya. Sam left me a note by the door.",
    "Priya won a contest today. On the way to the barn I stopped to leave Sam a note.",
    "I just got the note from Sara about clearing the barn. I plan to show it to Priya.",
    "I was watching the barn. Priya lent me a raincoat.",
    "I met Priya's friend at the barn. He had my note.",
    "I sent a note to Priya about the barn.",
    "I asked Priya to leave a note at the barn.",
  ]) {
    const f=familyStory(account);
    try { expect((await f.ask()).agent_context,account).toBe(""); }
    finally { f.store.close(); }
  }
});

test("another sibling, a withdrawal or a second account prevents an unsupported link",async()=>{
  const f=familyStory();
  try {
    f.seed("sibling",at(5),"Erin is my younger sister.",{
      kind:"assertion",subject:"Alex",predicate:"younger_sister",object:"Erin"});
    expect((await f.ask()).agent_context).toBe("");
    const older=question.replace("my sister","my older sister");
    expect((await f.ask(older)).agent_context).toContain(letter);
    f.remove("sibling");
    expect((await f.ask()).agent_context).toContain(letter);
    f.seed("other",at(6),"Priya gave me a note about clearing the barn. I put it in a drawer.",{predicate:"personal_moment"});
    expect((await f.ask()).agent_context).toBe("");
    f.remove("note");
    expect((await f.ask()).agent_context).toContain("drawer");
    f.remove("other");
    expect((await f.ask()).agent_context).toBe("");
  } finally { f.store.close(); }
  for (const relation of ["I never said Priya was my older sister.","She wrote, ‘Priya is my older sister.’"]) {
    const f=familyStory(letter,relation);
    try { expect((await f.ask()).agent_context).toBe(""); }
    finally { f.store.close(); }
  }
});
