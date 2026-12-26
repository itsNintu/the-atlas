import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const examples=[
  ["When I passed along the alumni journal at lunch, who got it from me?",
    "I passed the alumni journal to Eva over lunch while the bread cooled.",
    "I passed the alumni journal along at lunch.",
    "I passed the alumni journal to Eva after lunch."],
  ["That box of red ribbons we gave away, who got it?",
    "We gave the box of red ribbons to the dance teacher at the studio.",
    "We gave away the whole box of red ribbons after Christmas.",
    "We gave the box of blue ribbons to Wei. Red ribbons stayed upstairs."],
  ["Who received the code we sent out for the kayak reservation?",
    "We sent Shawn the reservation code for the kayak so he could pick up the ticket.",
    "We sent out the code for the kayak reservation.",
    "We sent the code to Shawn about the bus reservation."],
  ["Remember the letter I passed in history class? Who was it to?",
    "I passed a sealed letter to Vida in history class asking her to bring yarn.",
    "I passed a letter in history class and sat down.",
    "Vida passed me a letter in history class."],
  ["Who was it that we passed the plate of almonds to at the reception?",
    "At the reception we passed Gemma the plate of almonds so she could take some.",
    "We passed the plate of almonds around at the reception.",
    "At the reception we passed the plate of peanuts to Jack while he ate some almonds."],
] as const;

for (const [i,[query,direct,partial,other]] of examples.entries()) {
  test("a follow-up needs the person who received the complete item — "+query,async()=>{
    for (const ordinary of [true,false]) {
      expect(passageRelevant(query,direct,ordinary),direct).toBe(true);
      for (const wrong of [partial,other]) expect(passageRelevant(query,wrong,ordinary),wrong).toBe(false);
    }
    for (const reader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("follow-up-"+i,async({add,ask,forget})=>{
        const record=(key:string,text:string,age:number)=>add(key,age,text,{predicate:"personal_moment"});
        if (reader) {
          await record("direct",direct,7);
          await ask("alone",query,"Only the requested person.");
        }
        await record("partial",partial,4);
        await record("other",other,3);
        if (!reader) {
          await ask("unsupported",query,"No identified recipient.");
          await record("direct",direct,7);
        }
        await ask("mixed",query,"Only the requested person.");
        await forget("direct");
        await ask("withdrawn",query,"No identified recipient.");
      },false,undefined,reader?{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===direct?20:80);
        },
      }:undefined);
      for (const row of rows) {
        const answered=row.label==="alone" || row.label==="mixed";
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(answered?["direct"]:[]);
        expect(row.agent_context.includes(direct),row.label).toBe(answered);
        expect(row.agent_context,row.label).not.toContain(partial);
        expect(row.agent_context,row.label).not.toContain(other);
        if (row.label==="withdrawn") expect(row.source_messages).not.toContain("direct");
      }
      expect(offered).not.toContain(partial);
      expect(offered).not.toContain(other);
    }
  });
}

test("a meal belongs to the handoff, not a later plan or another item",()=>{
  const [query]=examples[0];
  for (const text of [
    "At lunch I passed along the alumni journal to Eva.",
    "I passed the alumni journal along to Eva at lunch.",
    "I passed the alumni journal along at lunch to Eva.",
    "Eva got the alumni journal from me at lunch.",
    "I passed the alumni journal to Eva during lunch.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "I passed the alumni journal to Eva for a meeting at lunch.",
    "Eva passed the alumni journal to me at lunch.",
    "I passed the alumni journal to her at lunch.",
    "I passed the alumni journal to a stranger at lunch.",
    "At lunch I passed the alumni journal to Eva at dinner.",
    "At lunch, I passed along the alumni journal. We spoke with Eva.",
    "I passed the alumni journal to Eva before she arrived at lunch.",
    "I passed the alumni journal at lunch and the pretzel to Eva.",
    "I passed Leo the golf magazine at lunch and the alumni journal at dinner.",
    "I passed the alumni journal to Eva at lunch. I was wrong.",
    "I passed the alumni journal to Eva at lunch. I passed it to Lee at lunch.",
    "We passed the alumni journal to Eva at lunch.",
    "I almost passed the alumni journal to Eva at lunch.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
  expect(passageRelevant(query.replace("from me","from us"),examples[0][1])).toBe(false);
});

test("a gift needs the contents, one recipient and no conflicting return",()=>{
  const [query]=examples[1];
  for (const text of [
    "We gave Mei our box of red ribbons.",
    "We gave our box of red ribbons away to Mei.",
    "We gave away the box of red ribbons to my cousin.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "We gave the box of red ribbons to our storage locker.",
    "We gave the box of red ribbons to someone at the studio.",
    "We gave her the box of red ribbons.",
    "We gave our box of red ribbons to the wrong person.",
    "I gave Nora the box of red ribbons.",
    "Our dance teacher gave us the box of red ribbons.",
    "We gave a few red ribbons from the box to Mike.",
    "We gave away the box of red ribbons and paid Lily.",
    "We gave a box of red ribbons. Later my cousin gave it to Sam.",
    "We gave our box of red ribbons back to Avy.",
    "We gave the box of red ribbons to Jay at the studio and to Zoe later.",
    "We gave the box of red ribbons to Jay and Zoe.",
    "We gave the box of red ribbons to Jay, Zoe.",
    "We gave the box of red ribbons to Jay / Zoe.",
    "We gave the box of red ribbons to Jay. Then to Zoe.",
    "We gave the box of red ribbons to Jay. Wait, I meant Zoe.",
    "We gave the box of red ribbons to Jay. It may have been Zoe.",
    "We gave the box of red ribbons to my sisters.",
    "We gave the box of red ribbons to the children.",
    "We gave the box of red ribbons to a man.",
    "We gave the box of red ribbons to the teachers.",
    "We gave the box of red ribbons to Jay or Zoe.",
    "Our neighbor claimed we gave the box of red ribbons to Jay.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

test("keep a message and the service it concerned together",()=>{
  for (const form of ["got","received"]) {
    const query=examples[2][0].replace("received",form);
    for (const text of [
      "We sent out the code to Shawn for the kayak reservation.",
      "We sent out the code for the kayak reservation to Shawn.",
      "We sent Shawn the reservation code for the kayak.",
    ]) expect(passageRelevant(query,text),text).toBe(true);
    for (const text of [
      "We sent Shawn the reservation code for the kayak race.",
      "We sent Shawn a confirmation for the kayak reservation.",
      "We sent Shawn the reservation code. Our kayak was delivered.",
      "We sent the code to Shawn and got the confirmation for the kayak reservation.",
      "We sent someone the code for the kayak reservation.",
      "We sent Shawn a code for the kayak reservation office.",
      "We sent out the code for the kayak reservation. We sent Shawn another code.",
      "We sent the code to Shawn at the desk for the kayak reservation.",
      "Shawn sent us the code for the kayak reservation.",
      "We forwarded our reservation code for the canoe to Shawn. We had a kayak.",
    ]) expect(passageRelevant(query,text),text).toBe(false);
  }
});

test("the object and setting of the introductory question stay on the exchange",()=>{
  const [query]=examples[3];
  for (const text of [
    "I passed Vida a letter in history class.",
    "I passed a letter to my friend in history class.",
    "I passed the handwritten letter to my aunt in history class.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "I passed a letter to Vida after history class.",
    "I passed Vida a letter during art class about history.",
    "I passed a letter to the office in history class.",
    "I passed a letter to an unnamed teacher in history class.",
    "I passed Kaya a picture of the letter in history class.",
    "I passed a letter to Kaya asking her to meet me in history class.",
    "I passed a letter in history class. I asked Kaya about it.",
    "I passed the history class and gave Vida a letter.",
    "I heard that I passed Vida a letter in history class.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

test("a recipient found through the sender stays private and follows corrections",async()=>{
  const [query,first,partial]=examples[2];
  const revised=first.replace("Shawn","Mika");
  const f=companionFixture();
  try {
    const read=(options={})=>f.recall(query,at(15),{
      unverified_speaker:false,companion_details:true,token_budget:220,...options,
    });
    f.seed("sender",at(3),first,{predicate:"personal_moment"});
    f.seed("receipt",at(5),partial,{predicate:"personal_moment"});
    expect((await read()).agent_context).toContain(first);
    for (const options of [{unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
        {withhold_history:true},{companion_details:false}]) {
      const packet=await read(options);
      expect(packet.companion?.recollections??[]).toEqual([]);
      expect(packet.agent_context).not.toContain(first);
    }
    f.seed("sender",at(3),revised,{predicate:"personal_moment"},{revision:2});
    const corrected=await read();
    expect(corrected.companion?.recollections?.map(r=>r.source.revision)).toEqual([2]);
    expect(corrected.agent_context).toContain(revised);
    expect(corrected.agent_context).not.toContain(first);
    f.event("sender",partial,at(3),{revision:3});
    expect((await read()).companion?.recollections??[]).toEqual([]);
    f.remove("sender",4);
    expect((await read()).companion?.recollections??[]).toEqual([]);
  } finally { f.store.close(); }
});
