import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const key="Who did I hand the keys to the rehearsal room to?";
const examples=[
  [key, "I handed Nola the keys to the rehearsal room when practice ended.",
    "I handed over the keys to the rehearsal room when practice ended.",
    "I handed the keys to the recording room to Dale when practice ended."],
  [key, "I handed the keys to the rehearsal room to Fran before leaving.",
    "I handed over the keys to the rehearsal room before leaving.",
    "I handed Chris the keys to the dressing room before leaving."],
  ["Who did we give the key to our cottage to?",
    "We gave the key to our cottage to Jules for the weekend.",
    "We gave the key to our cottage away for the weekend.",
    "We gave the key to my cottage to Louis."],
  ["Who did I pass the tickets to the outdoor concert to?",
    "I passed the tickets to the outdoor concert to Saeed at the gate.",
    "I passed on the tickets to the outdoor concert at the gate.",
    "I passed Maren the tickets to the indoor concert at the gate."],
];
for (const [i,[query,answer,partial,other]] of examples.entries()) {
  test("keep the destination with the object before checking its recipient — "+answer,async()=>{
    for (const ordinary of [true,false]) {
      expect(passageRelevant(query,answer,ordinary),answer).toBe(true);
      for (const text of [partial,other]) expect(passageRelevant(query,text,ordinary),text).toBe(false);
    }
    for (const first of ["target","partial","other"] as const) {
      const offered:string[]=[];
      const rows=await runStory("destination-"+i,async({add,ask,forget})=>{
        const sources={target:answer,partial,other};
        const record=(key:keyof typeof sources)=>add(key,key==="target"?6:3,sources[key],{predicate:"personal_moment"});
        await record(first);
        await ask("alone",query,"Use only a supported recipient.");
        for (const name of ["target","partial","other"] as const) if (name!==first) await record(name);
        await ask("mixed",query,"Identify the recipient.");
        await forget("target");
        await ask("removed",query,"No evidence.");
      },false,undefined,first==="target"?undefined:{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===answer?20:80);
        },
      });
      for (const row of rows) {
        const hit=row.label==="mixed" || first==="target" && row.label==="alone";
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,first+" "+row.label).toEqual(hit?["target"]:[]);
        expect(row.agent_context.includes(answer),row.label).toBe(hit);
        expect(row.agent_context,row.label).not.toContain(other);
        expect(row.agent_context,row.label).not.toContain(partial);
        if (row.label==="removed") expect(row.source_messages).not.toContain("target");
      }
      expect(offered).not.toContain(partial);
      expect(offered).not.toContain(other);
    }
  });
}

test("the place the keys open never supplies the missing person",()=>{
  for (const q of [key,"To whom did I hand the keys to the rehearsal room?",
    "Do you remember who I handed the keys to the rehearsal room to?"]) {
    for (const text of [
      "I handed the keys to the rehearsal room to Leon.",
      "I handed my cousin the keys to the rehearsal room.",
      "I handed over the keys to the rehearsal room to the manager.",
      "I handed the rehearsal room keys to Leon.",
      "I handed Leon the keys for the rehearsal room.",
      "Leon received the keys to the rehearsal room from me.",
      "Leon was the one I handed the keys to the rehearsal room to.",
    ]) expect(passageRelevant(q,text),q+" "+text).toBe(true);
    for (const text of [
      "I handed the keys to the rehearsal room.",
      "I handed over the keys to the rehearsal room. The manager left.",
      "I handed the keys to the rehearsal room to someone.",
      "I handed the keys to the rehearsal room to her.",
      "I handed the keys to the rehearsal room to my cousin and brother.",
      "I handed over the keys to the rehearsal room and gave a map to Leon.",
      "I handed Leon the keys to the rehearsal room annex.",
      "I handed the keys to the rehearsal room annex to Leon.",
      "I handed Leon the keys to the locker room at the rehearsal room.",
      "I handed the keys to the storage room to Leon. We met at the rehearsal room.",
      "I handed Leon the keys. I was in the rehearsal room.",
      "I handed Leon the room keys during rehearsal.",
      "I handed Leon a label for the keys to the rehearsal room.",
      "I handed the keys to Leon at the rehearsal room.",
      "I nearly handed Leon the keys to the rehearsal room.",
      "I was told that I handed Leon the keys to the rehearsal room.",
      "I handed the keys to the rehearsal room to Leon. I was mistaken.",
      "I handed the keys to the rehearsal room to the equipment locker.",
      "Leon handed me the keys to the rehearsal room.",
      "We handed the keys to the rehearsal room to Leon.",
      "I handed my aunt the keys to the rehearsal room. I handed Leon the keys to the rehearsal room.",
      "I handed Nora the keys to the rehearsal room at four and gave them to Cam at five.",
      "I handed Nora the keys to the rehearsal room, then passed the keys to the rehearsal room to Leon.",
      "Nora received the keys to the rehearsal room from Joan and a clipboard from me.",
    ]) expect(passageRelevant(q,text),q+" "+text).toBe(false);
  }
});


test("the owner's key and the room it opens retain separate modifiers",()=>{
  const q="Who did I hand my spare key to our studio to?";
  for(const text of [
    "I handed Leon my spare key to our studio.",
    "I handed my spare key to our studio to Leon.",
  ]) expect(passageRelevant(q,text),text).toBe(true);
  for(const text of [
    "I handed Leon our spare key to our studio.",
    "I handed my spare key to my studio to Leon.",
    "I handed my spare key to our studio door to Leon.",
    "I handed the key to our studio to Leon.",
    "I handed Leon my spare key at our studio.",
  ]) expect(passageRelevant(q,text),text).toBe(false);
});
