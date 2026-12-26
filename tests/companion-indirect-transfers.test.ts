import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const examples=[
  ["I'm picturing that rush at the rink with my silver whistle. Whose hands did I put it in?",
    "In the rush at the rink I handed my silver whistle to Beth so I could tie my skates.",
    "I handed over my silver whistle at the rink. I had to tie my skates.",
    "I put my silver whistle in Hugo's hands at the park."],
  ["That small retirement bouquet we had delivered from the flower shop, who did it go to?",
    "We had the flower shop send Mina a small bouquet for her retirement with a card.",
    "We had a small retirement bouquet delivered from the flower shop.",
    "We had the flower shop send Henry a small bouquet for his promotion."],
  ["The letter I posted from the ticket office in Lisbon, who was it for?",
    "I sent Billie a letter from the ticket office in Lisbon while waiting for the show.",
    "I posted a letter from the ticket office in Lisbon before lunch.",
    "I sent a letter to Caro from the ticket office in Faro on the way to Lisbon."],
  ["Somebody borrowed our telescope the night of the winter parade. Can you recall who?",
    "We lent our telescope to Dara the night of the winter parade.",
    "We loaned out our telescope the night of the winter parade.",
    "We borrowed a telescope from Enzo the night of the winter parade."],
  ["My blue cloak came back stained after the school play. Who had borrowed it from me?",
    "I lent Ezra my blue cloak at the school play and it came back stained.",
    "I loaned out my blue cloak for the school play. It came back stained.",
    "I borrowed a blue cloak from Fran at the school play."],
  ["I remember holding the flag at the rally, then passing it along. Who was next after me?",
    "Kira was beside me at the rally. I passed her the flag when my arm got tired.",
    "At the rally I passed the flag along when my arm got tired.",
    "I got the flag from Ken at the rally and passed it on."],
  ["I can see myself passing a pencil under the bench in art. Who was on the other end of that exchange?",
    "I passed Vic a pencil under the bench in art and he finished his drawing.",
    "I passed a pencil under the bench in art and got a new one later.",
    "I passed Noor a pencil under the bench in music for her art sketchbook."],
  ["I remember I emailed someone the map for our workshop site near the canal. Who was that?",
    "I saved a map where we held our workshop near the canal and sent it to Tessa by email.",
    "I emailed the map for our workshop site near the canal just before lunch.",
    "I received the map for our workshop site near the canal in an email from Ari."],
];

for (const [i,[query,direct,partial,other]] of examples.entries()) {
  test("an introduction keeps its recipient, object and setting together — "+query,async()=>{
    for (const ordinary of [false,true]) {
      expect(passageRelevant(query,direct,ordinary),direct).toBe(true);
      for (const wrong of [partial,other]) expect(passageRelevant(query,wrong,ordinary),wrong).toBe(false);
    }
    for (const first of ["direct","partial","other"] as const) {
      const offered:string[]=[];
      const rows=await runStory("indirect-"+i,async({add,ask,forget})=>{
        const entries={direct,partial,other};
        const record=(key:keyof typeof entries)=>add(key,key==="direct"?7:4,entries[key],{predicate:"personal_moment"});
        await record(first);
        await ask("alone",query,"Only the supported recipient.");
        for (const key of ["direct","partial","other"] as const) if (key!==first) await record(key);
        await ask("mixed",query,"Only the supported recipient.");
        await forget("direct");
        await ask("withdrawn",query,"No evidence.");
      },false,undefined,first==="direct"?undefined:{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===direct?10:90);
        },
      });
      for (const row of rows) {
        const answer=row.label==="mixed" || row.label==="alone" && first==="direct";
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,first+" "+row.label).toEqual(answer?["direct"]:[]);
        expect(row.agent_context.includes(direct),row.label).toBe(answer);
        expect(row.agent_context,row.label).not.toContain(partial);
        expect(row.agent_context,row.label).not.toContain(other);
        if (row.label==="withdrawn") expect(row.source_messages).not.toContain("direct");
      }
      expect(offered).not.toContain(partial);
      expect(offered).not.toContain(other);
    }
  });
}

test("the person holding an item is explicit in a transfer by the speaker",()=>{
  const [query]=examples[0];
  for (const text of [
    "I put my silver whistle in Nell's hands at the rink.",
    "At the rink, I handed Nell my silver whistle.",
    "I put my silver whistle into my brother's hands at the rink.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "I put my silver whistle in her hands at the rink.",
    "I put my silver whistle in someone's hands at the rink.",
    "At the rink I handed my silver whistle to the equipment desk.",
    "At the rink I handed Nell my copper whistle.",
    "At the rink Nell handed me my silver whistle.",
    "At the rink we handed Nell my silver whistle.",
    "At the rink I nearly handed Nell my silver whistle.",
    "I heard that I handed Nell my silver whistle at the rink.",
    "I handed Nell my silver whistle. I went to the rink.",
    "I waved at the rink and handed Nell my silver whistle at the lodge.",
    "At the rink I put my silver whistle in Nell's hands at the lodge.",
    "I handed my silver whistle to Nell at the rink annex.",
    "I handed Nell my silver whistle near the bar so she could perform at the rink.",
    "I put my silver whistle in the manager's office at the rink.",
    "I handed Nell my silver whistle at the rink. I was mistaken.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

test("a sender, a courier or a place alone cannot identify a delivery recipient",()=>{
  const [query]=examples[1];
  for (const text of [
    "We had the flower shop deliver a small retirement bouquet to Ana.",
    "We had the flower shop send my mother a small bouquet for her retirement.",
    "We sent Ana a small retirement bouquet from the flower shop.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "We had the flower shop send her a small bouquet for her retirement.",
    "We had the flower shop send a small bouquet for her retirement.",
    "We had the flower shop send someone a small retirement bouquet.",
    "We had the flower shop send a small retirement bouquet to the office.",
    "We had the gift shop send Ana a small retirement bouquet. I visited the flower shop.",
    "We had the flower shop send Ana a large retirement bouquet.",
    "We had the flower shop send Ana a small bouquet and later celebrated her retirement.",
    "I had the flower shop send Ana a small retirement bouquet.",
    "We never had the flower shop send Ana a small retirement bouquet.",
    "We had the flower shop send Ana a small retirement bouquet. I got that wrong.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});


test("a short loan question keeps the same item and the direction of the loan",()=>{
  const [query,account,partial,reverse]=examples[4];
  for (const form of ["borrowed","had borrowed","’d borrowed"]) {
    const question=query.replace(" had borrowed",form.startsWith("’")?form:" "+form);
    expect(passageRelevant(question,account),question).toBe(true);
    for (const text of [partial,reverse,"I lent Ezra my blue cloak for the street party and it came back stained."])
      expect(passageRelevant(question,text),text).toBe(false);
  }
});

test("a pronoun in a handoff needs a single nearby participant at the named place",()=>{
  const [query]=examples[5];
  for (const prior of [
    "Kira and Jade were beside me at the rally.", "Kira was beside me at the rally with Jade.",
    "She was beside me at the rally.", "Kira was beside me at the meeting.",
    "Someone was beside me at the rally.", "My cousin was beside me at the rally.",
  ]) expect(passageRelevant(query,prior+" I passed her the flag."),prior).toBe(false);
});

test("a message recipient needs the same item, channel and event",()=>{
  const [query]=examples[7];
  for (const text of [
    "I emailed Tessa the map for our workshop site near the canal.",
    "I sent the map for our workshop site near the canal to Tessa in an email.",
    "I sent the map for our workshop site near the canal to Tessa by email.",
    "I drew a map where we held our workshop near the canal and emailed it to Tessa.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "I emailed Tessa the map for our workshop site near the school.",
    "I texted Tessa the map for our workshop site near the canal.",
    "I texted Tessa the map for our workshop site near the canal by email.",
    "I saved a map where we held our workshop near the canal and sent it to Tessa by text.",
    "I saved a map where we held our workshop near the canal and Ari sent it to Tessa by email.",
    "I saved a map where we held our workshop near the canal and emailed an invoice to Tessa.",
    "I saved a map where we held our workshop near the canal and almost emailed it to Tessa.",
    "I saved a map where we held our workshop near the canal and emailed it to someone.",
    "I heard that I emailed Tessa the map for our workshop site near the canal.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});
