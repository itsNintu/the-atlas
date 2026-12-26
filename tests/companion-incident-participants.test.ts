import {expect,test} from "bun:test";
import type {Reader} from "../src/companion-reader.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {runStory} from "../scripts/companion-agent-transfer.ts";

const accounts=[
  ["What did I sketch on my postcard to Mona?",
   "I sent Mona a postcard. I sketched a heron beside the stamp.",
   "I got a postcard from Mona. She sketched a lighthouse beside the stamp."],
  ["What did Ezra draw on the card he sent me from the coast?",
   "I got a postcard from Ezra at the coast. He drew a sailboat on it.",
   "My postcard to Ezra from the coast showed the ferry. I drew a gull on it."],
  ["What did Anya call me about after the exhibition?",
   "Anya called me after the exhibition about my broken picture frame.",
   "After the exhibition Anya and I loaded my picture frame into a taxi."],
  ["What did my brother ask when he called me about the concert?",
   "My brother rang me about the concert to ask if I'd kept the spare ticket.",
   "I called my brother about the concert. He asked for a lift back."],
  ["What was in the picture she showed me?",
   "She showed me a picture of two seals by the jetty when I was on holiday.",
   "I showed her a picture of three gulls by the jetty when I was on holiday."],
  ["What was written on the letter I sent Ellis?",
   "I sent Ellis a letter. I wrote my arrival date across the top.",
   "Ellis sent me a letter with the date of the party written on the back."],
  ["Why did I soften my note about the rubbish in the courtyard?",
   "I left a note about the rubbish in our courtyard. I rewrote it because I felt bad about complaining.",
   "The neighbours left me a note about the rubbish in our courtyard. I softened the message when I read it out."],
  ["How did I edit my letter about the noise from the kennels?",
   "I wrote a letter about the noise from the kennels. I edited out the breed of dog.",
   "I got a letter about the noise from the kennels. The breeder edited it for me."],
  ["What was on the cake I baked for May?",
   "I baked May a cake with a sugar horse on top.",
   "May baked a cake for me. She put a little red car on it."],
  ["What did I put on the scarf I knitted for Arlo?",
   "I knitted a scarf for Arlo. I put his initials on it.",
   "Arlo knitted a scarf for me. He put my initials on it."],
  ["What color was the bowl Dina made for me?",
   "Dina made a bowl for me in pottery class. It was a bright yellow.",
   "I made Dina a green bowl in pottery class."],
  ["I made a bowl for Dina. What color did I glaze it?",
   "I made a bowl for Dina. I glazed it red.",
   "Dina made a bowl for me. I glazed it blue.",
   "I made a bowl for Dina. I glazed it yesterday."],
  ["Dina made a bowl for me. What colour was it?",
   "Dina made a bowl for me in pottery class. It was a bright yellow.",
   "I made Dina a red bowl.",
   "Dina made a bowl for me. It was in a red bag."],
  ["I built a toy boat for Mae. What colour did I paint it?",
   "I built a toy boat for Mae. I painted it pale blue.",
   "Mae built a toy boat for me. I painted it red.",
   "I built a toy boat for Mae. I painted it in class."],
  ["I made a box for Nell. What finish did I use on it?",
   "I made a box for Nell. I used a satin finish on it.",
   "Nell made a box for me. I used a matte finish on it.",
   "I made a box for Nell. I changed the finish on it."],
] as const;

for (const [question,answer,wrong,partial] of accounts) {
  test("a detail requires the original participants — "+question,()=>{
    for(const plain of [true,false]){
      expect(passageRelevant(question,answer,plain),answer).toBe(true);
      expect(passageRelevant(question,wrong,plain),wrong).toBe(false);
      if (partial) expect(passageRelevant(question,partial,plain),partial).toBe(false);
    }
  });
}

test("a maker, one item and its recipient belong to the same action",()=>{
  const general="What do you remember about the bowl I made for Dina?";
  for (const q of [
    general,
    "What color was the bowl I made for Dina?",
    "I made a bowl for Dina. What color did I glaze it?",
    "I can't remember the bowl I made for Dina. What color did I glaze it?",
  ]) {
    for (const wrong of [
      "I made a bowl for Dina's mother. I glazed it green.",
      "I made a bowl for Dina Jones. I glazed it green.",
      "Dina gave me the first bowl she made in pottery class.",
      "I made a bowl for Jo, and Dina liked the color.",
      "I got a bowl for Dina and made a green cup for her.",
      "I made a cup for Dina. I glazed the bowl red.",
      "I made Dina a bowl holder. I put a red bowl on it.",
      "I made a bowl and a cup for Dina. I glazed the cup red.",
      "I made a bowl for someone else. Dina did the glazing.",
      "I glazed the bowl I made for Dina's aunt red on the inside.",
      "I glazed the bowl I made for Dina Moore red on the inside.",
      "We made a bowl for Dina in class. I glazed it red.",
      "Jo made a bowl for Dina. I glazed it red.",
      "Jo told me I made a bowl for Dina.",
      "I nearly made a bowl for Dina.",
      "I made a bowl for Dina. Actually I never made one.",
      "He repeated the line ‘I made a bowl for Dina.’",
    ]) expect(passageRelevant(q,wrong),q+" / "+wrong).toBeFalse();
    for (const right of [
      "I made a bowl for Dina. I glazed it red.",
      "I made Dina a small clay bowl and glazed it red.",
      "I glazed the bowl I made for Dina red on the inside.",
    ]) expect(passageRelevant(q,right),q+" / "+right).toBeTrue();
    for (const incomplete of [
      "I made a small clay bowl for Dina at the workshop.",
      "I made a clay bowl for Dina. I told Dina it was my first.",
    ]) expect(passageRelevant(q,incomplete),q+" / "+incomplete).toBe(q===general);
  }
});

test("the named creation itself needs the colour or finish",()=>{
  const question="I can't picture the inside of the bowl I made for Dina. What color did I glaze it?";
  for(const reply of [
    "I made Dina a bowl at the workshop. The handle cracked in the kiln.",
    "I made Dina a blue bowl. I glazed it yesterday.",
    "I made Dina a bowl. I glazed the outside teal.",
    "I made Dina a bowl. I glazed it with a red brush.",
    "I made Dina a bowl. I painted it red.",
    "I made Dina a bowl. She glazed it red.",
    "I made Dina a bowl. I glazed a dish blue.",
    "I made Dina a bowl and a cup. I glazed it pink.",
    "I made Dina a bowl. I made a cup. I glazed it orange.",
    "I made Dina a bowl. I never glazed it red.",
    "I made Dina a bowl. I was going to glaze it green.",
    "I made Dina a bowl. I thought I glazed it black.",
    "I made Dina a bowl. I glazed it green. I got that wrong.",
    "I made Dina a bowl. I glazed it green. Actually I never glazed it.",
    "I made Dina a bowl. Did I glaze it red?",
  ]) expect(passageRelevant(question,reply),reply).toBeFalse();
  for(const reply of [
    "I made Dina a bowl. I glazed the inside dark green.",
    "I made a bowl for Dina and glazed it bright red on the inside.",
    "I glazed the bowl I made for Dina pale blue.",
    "I glazed the inside of the bowl I made for Dina emerald green.",
    "I made Dina a bowl. I used a turquoise glaze on it.",
    "I made Dina a bowl. I glazed it with a turquoise glaze.",
  ]) expect(passageRelevant(question,reply),reply).toBeTrue();
  const item="What colour was the bowl I made for Dina?";
  for (const reply of [
    "I made a pale blue bowl for Dina.",
    "I made a green bowl for Dina. I never used it.",
    "I made Dina a green bowl in pottery class.",
    "The bowl I made for Dina turned out red.",
    "I made Dina a bowl. Its glaze was dark blue.",
    "The bowl I made for Dina was glazed in sea green.",
  ]) expect(passageRelevant(item,reply),reply).toBeTrue();
  for (const reply of [
    "I made a bowl for Dina in the blue room.",
    "I made Dina a bowl. The handle was crimson.",
    "I made Dina a bowl. It was near a red vase.",
    "I made Dina a bowl. It had a red handle.",
    "I showed the red bowl I made for Dina Moore to my mother.",
    "I glazed the bowl I made for Dina Green.",
  ]) expect(passageRelevant(item,reply),reply).toBeFalse();
  const glaze="I made Dina a bowl. What colour was its glaze?";
  expect(passageRelevant(glaze,"I made Dina a blue bowl.")).toBeFalse();
  expect(passageRelevant(glaze,"Dina made me a bowl. Its glaze was blue.")).toBeFalse();
  expect(passageRelevant(glaze,"I made a bowl for Dina. Its glaze was blue.")).toBeTrue();
  const inside="What colour was the inside of the bowl I made for Dina?";
  expect(passageRelevant(inside,"I made Dina a blue bowl. Its outside was blue.")).toBeFalse();
  expect(passageRelevant(inside,"I made Dina a bowl. Its inside was blue.")).toBeTrue();
});

test("a follow-up after a named creation keeps the item and direction before ranking",async()=>{
  const answer="I made a bowl for Dina in the workshop. I glazed the inside crimson.";
  const other="Dina gave me the first bowl she made in the workshop. The inside was glazed blue.";
  const question="I can't picture the inside of the bowl I made for Dina. What color did I glaze it?";
  const offered:string[]=[];
  const inspect:Reader={enabled:()=>true,async score(r){
    offered.push(...r.texts);
    return r.texts.map(t=>t===other?30:20);
  }};
  for (const reader of [undefined,inspect]) {
    const rows=await runStory("makers",async({add,ask,forget})=>{
      const check=(key:string)=>ask(key,question,"Require the named recipient.");
      await add("other",2,other,{predicate:"personal_moment"});
      await check("other alone");
      await add("answer",3,answer,{predicate:"personal_moment"});
      await check("both");
      await forget("answer");
      await check("after removal");
      await forget("other");
      await add("restored",4,answer,{predicate:"personal_moment"});
      await check("answer alone");
    },false,undefined,reader);
    expect(rows.map(r=>r.packed_sources)).toEqual([[],["answer"],[],["restored"]]);
    for(const row of rows) {
      expect(row.skipped_sources).toEqual([]);
      expect(row.agent_context).not.toContain(other);
    }
  }
  expect(offered).not.toContain(other);
});

test("only a direct call from the requested caller qualifies",()=>{
  const question=accounts[2][0];
  for(const answer of [
    "I phoned Anya after the exhibition to discuss the new frames.",
    "Anya called me a good artist after the exhibition.",
    "Anya called my sister about me after the exhibition.",
    "Anya called after me as I left the exhibition.",
    "Anya called after her as we left the exhibition.",
    "Anya called me to the front after the exhibition.",
    "Anya called to the puppy after the exhibition.",
    "Anya called for an ambulance after the exhibition.",
    "I mentioned Anya when Elin called me about the exhibition.",
    "I called after Anya as we left the exhibition.",
    "Anya never called me about the exhibition.",
    "Anya was going to call me about the exhibition.",
    "Elin said Anya called me about the exhibition.",
    "I hope Anya called me about the exhibition.",
    "Anya called me about the exhibition. I got that wrong.",
    "Anya called me about the exhibition. Actually that never happened.",
    "Anya called me about the exhibition. I was wrong, she never phoned.",
  ]) expect(passageRelevant(question,answer),answer).toBe(false);
  for(const answer of [
    "Anya phoned me about the catalogue after the exhibition.",
    "Anya rang to ask if the exhibition was open.",
    "Anya called after the exhibition to discuss my painting.",
    "Anya rang after her exhibition to ask about the new gallery.",
    "I got a call from Anya after the exhibition. We talked about the picture frames.",
    "After the exhibition, Anya rang me about my first sale.",
  ]) expect(passageRelevant(question,answer),answer).toBe(true);
});

test("an unrelated use of the person's name cannot change the direction of the mail",()=>{
  const q=accounts[0][0];
  for(const answer of [
    "I mailed a postcard to Rene and drew Mona on the front.",
    "Mona sent me a postcard. I sent her a thank you note.",
    "I sent Mona my address. The postcard was on my desk.",
    "I never sent Mona a postcard.",
    "I wrote a postcard to Mona but never sent it.",
    "I sent Mona a postcard. Actually I didn't send it.",
    "I sent Mona a postcard. That wasn't true.",
    "I received a postcard from Mona while I was looking for a birthday card.",
    "Mona's sister sent me a postcard of the bridge.",
    "We read the story out loud. ‘I sent Mona a postcard.’",
    "I sent Mona a postcard holder covered in sketches.",
  ]) expect(passageRelevant(q,answer),answer).toBe(false);
  for(const answer of [
    "I mailed a postcard to Mona and drew a lark on the front.",
    "I posted a postcard of our old cottage to Mona and sketched a pair of owls.",
    "My postcard to Mona showed a ferry, so I added a sketch of our boat.",
    "I drew a ferry on a postcard and sent it to Mona.",
  ]) expect(passageRelevant(q,answer),answer).toBe(true);
});

test("a place of origin and another writer's card do not imply I received or sent mail",()=>{
  expect(passageRelevant("What did I draw on my postcard from Venice?",
    "I bought a postcard in Venice and drew a little gondola on the back.")).toBe(true);
  expect(passageRelevant("What did I see on the card to Elise from Finn?",
    "Finn sent Elise a birthday card. I saw a little cow on the back.")).toBe(true);
});

test("a photo and a postcard from the same sender can depict different events",()=>{
  const query="What was in the photo Celia sent me?";
  expect(passageRelevant(query,"Celia sent me a picture of our dog.")).toBe(true);
  expect(passageRelevant(query,"Celia sent me a postcard of the bay.")).toBe(false);
  expect(passageRelevant("What did the postmark do to the picture Celia sent me?",
    "Celia sent me a postcard of the bay. The postmark covered a little island.")).toBe(true);
});

test("showing a card and editing someone else's note do not assert authorship",()=>{
  expect(passageRelevant("Why did I show my birthday card to Mona?",
    "I showed Mona my birthday card so she could see the drawing.")).toBe(true);
  expect(passageRelevant("What made Ada soften my note about the race?",
    "Ada softened my note about the race because the coach was upset.")).toBe(true);
});

test("only a named relative may intervene between a role and the call",()=>{
  const q=accounts[3][0];
  for(const answer of [
    "My brother almost called me about the concert.",
    "My brother's partner called me about the concert.",
    "My brother and Finn called me about the concert.",
    "My brother thought Finn called me about the concert.",
    "My brother wished Finn had called me about the concert.",
  ]) expect(passageRelevant(q,answer),answer).toBe(false);
  for(const answer of [
    "I was home when my brother Finn called about the concert.",
    "I got a phone call from my brother about the concert.",
    "My brother had phoned me after the concert.",
  ]) expect(passageRelevant(q,answer),answer).toBe(true);
});

test("the item posted must be the one the question names",()=>{
  const q=accounts[0][0];
  for(const answer of [
    "My postcard to Mona Jones had a sketch of a ship on it.",
    "My postcard to Mona's sister showed her sketch.",
    "I bought a postcard and a print and sent it to Mona.",
    "I found a postcard under the letter and sent it to Mona.",
    "I gave a postcard to Paddy and sent it to Mona.",
    "I sent Mona a picture of a postcard.",
    "I sent Mona a ticket, then sent a postcard to Milo.",
  ]) expect(passageRelevant(q,answer),answer).toBe(false);
  for(const answer of [
    "I found a postcard of my old school at the stall by the pier and mailed it to Mona.",
    "I chose a postcard at the post office and sent it to Mona.",
    "I sent Mona a postcard of the lake. I hadn't remembered the name of the boat.",
    "My postcard to Mona had a sketch of the river.",
  ]) expect(passageRelevant(q,answer),answer).toBe(true);
});

for (const [i,[question,answer,other,partial]] of accounts.entries()) {
  test("protected reads withhold a different interaction after withdrawal — "+question,async()=>{
    const offered:string[]=[];
    // A local callback deliberately favors any competing text. It
    // should only ever receive the uniquely eligible passage.
    const inspect:Reader={enabled:()=>true,async score(r){
      offered.push(...r.texts);
      return r.texts.map(t=>t===answer?20:30);
    }};
    for(const reader of [undefined,inspect]) {
      const rows=await runStory("recipient-"+i,async({add,ask,forget})=>{
        const check=(key:string)=>ask(key,question,"Keep the direction and participants of the interaction.");
        await add("other",2,other,{predicate:"personal_moment"});
        await check("other alone");
        if (partial) {
          await add("partial",5,partial,{predicate:"personal_moment"});
          await check("other and incomplete");
        }
        await add("requested",3,answer,{predicate:"personal_moment"});
        await check("both");
        await forget("requested");
        await check("after withdrawal");
        await forget("other");
        if (partial) {
          await check("incomplete alone");
          await forget("partial");
        }
        await add("alone",4,answer,{predicate:"personal_moment"});
        await check("requested alone");
      },false,undefined,reader);
      const expected=partial ? [[],[],["requested"],[],[],["alone"]] : [[],["requested"],[],["alone"]];
      for (const [j,row] of rows.entries()) {
        expect(row.skipped_sources,question).toEqual([]);
        expect(row.packed_sources_partial,question).toBeUndefined();
        expect(row.source_messages,question).toEqual(expected[j]);
        expect(row.packed_sources,question).toEqual(expected[j]);
        if (expected[j].length) {
          expect(row.agent_context,question).toContain(answer);
          expect(row.agent_context,question).not.toContain(other);
          if (partial) expect(row.agent_context,question).not.toContain(partial);
        } else expect(row.agent_context,question).toBe("");
      }
    }
    expect(offered).toContain(answer);
    expect(offered.every(p=>p===answer)).toBe(true);
  });
}
