import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {requestedEventDetail} from "../src/companion-event-detail.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const cases=[
  ["What happened to the scarf Dad wore to the concert?",
    "Dad wore my wool scarf to the concert. The fringe came apart.",
    "I wore Dad's wool scarf to the concert. I saw the fringe break.",
    "Dad wore a green scarf to the match. I wore mine to the concert."],
  ["What did I find in the jacket Dad wore to the wedding?",
    "Dad wore my linen jacket to the wedding. I found a brooch in a pocket.",
    "I wore Dad's old jacket to the wedding. I found a strip of pictures.",
    "Dad wore my coat to the wedding. I found a token in his old jacket."],
  ["What happened to the red dress my cousin wore to the party?",
    "My cousin wore her red dress to the party. I splashed tea over it.",
    "I wore my red dress to the party. My cousin admired it.",
    "My cousin wore her blue dress to the party. I wore my red dress."],
  ["What did I find in the coat I wore to the graduation party?",
    "I wore my coat to the graduation party. I found a note inside it.",
    "Mum wore my coat to the graduation party. I found a card in it.",
    "I wore my coat to the garden party. I only took it off for the graduation party."],
] as const;

for (const [i,[query,answer,...others]] of cases.entries()) {
  test("an owner or bystander cannot stand in for the wearer — "+query,async()=>{
    for (const scoring of [false,true]) {
      expect(passageRelevant(query,answer,scoring)).toBeTrue();
      for (const other of others) expect(passageRelevant(query,other,scoring),other).toBeFalse();
      const offered:string[]=[];
      const rows=await runStory("wearer-"+i,async({add,ask,forget})=>{
        const check=(label:string)=>ask(label,query,"The matching account, if available.");
        for (const [j,story] of others.entries()) await add("other"+j,j+2,story,{predicate:"personal_moment"});
        await check("wrong person, thing or occasion");
        await add("answer",1,answer,{predicate:"personal_moment"});
        await check("competing reports");
        await forget("answer");
        await check("withdrawn");
        for (const [j] of others.entries()) await forget("other"+j);
        await add("alone",4,answer,{predicate:"personal_moment"});
        await check("alone");
      },false,undefined,scoring ? {
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===answer?10:90);
        }
      } : undefined);
      for (const row of rows) expect(row.skipped_sources,row.label).toEqual([]);
      expect(offered).toEqual(scoring ? [answer,answer] : []);
      expect(rows.map(r=>r.packed_sources)).toEqual([[],["answer"],[],["alone"]]);
    }
  });
}

test("a relative clause can identify the wearer separately from the owner",()=>{
  const q="who made the suit my sister wore to her own retirement lunch";
  const fits=(line:string)=>requestedEventDetail(q)?.([line],line);
  for (const line of [
    "my sister wore a linen suit to her retirement lunch and i took a photo",
    "at her own retirement lunch my sister wore my suit",
  ]) expect(fits(line),line).toBeTrue();
  for (const line of [
    "for my own retirement dinner i had my sister repair my velvet suit",
    "my sister wore a linen suit to my retirement lunch",
    "my sister wore a hat to her retirement lunch and i made her a suit later",
    "my sister wore a linen suit to her retirement dinner and i made the lunch",
    "for her retirement lunch my sister got a tie",
    "for her retirement lunch my sister got lunch for the suit seller",
    "my sister made the suit i wore to her own retirement lunch",
    "my sister never wore a suit to her own retirement lunch",
    "my sister wore no suit to her own retirement lunch",
    "my sister wore a tie from my suit to her own retirement lunch",
    "my sister wore a tie but no suit to her own retirement lunch",
    "my sister wore a suit to her own retirement lunch, but i made that up",
    "my sister wore a suit to her own retirement lunch, but it was a joke",
    "my sister wore a suit to her own retirement lunch in my dream",
    "my sister wore a suit to her own retirement lunch rehearsal",
    "i had a dream that my sister wore a suit to her own retirement lunch",
    "i heard my sister wore a suit to her own retirement lunch",
  ]) expect(fits(line),line).toBeFalse();
  for (const question of ["did my sister wear a suit to her retirement lunch",
    "what was the suit i wore to work made of","what happened to the scarf i wore when we went sailing",
    "which hat did she wear to her retirement lunch","who wore the same jacket as me"])
    expect(requestedEventDetail(question),question).toBeUndefined();
});

test("the occasion and wearer stay attached even without an explicit owner",()=>{
  const q="who fixed the hat that robin wore to mia's party";
  const fits=(line:string)=>requestedEventDetail(q)?.([line],line);
  for (const line of [
    "robin wore my linen hat to mia's party and i fixed the brim",
    "at mia's party, robin was wearing a straw hat",
    "robin put on his hat for mia's party",
  ]) expect(fits(line),line).toBeTrue();
  for (const line of [
    "mia wore robin's hat to mia's party",
    "robin wore mia's hat to his party",
    "robin wore my hat to kay's party after mia's party",
    "robin wore a hat to mia's party rehearsal",
    "robin's sister wore a hat to mia's party",
    "robin nearly wore a hat to mia's party",
    "i told robin i wore my hat to mia's party",
  ]) expect(fits(line),line).toBeFalse();
});

test("two adjacent statements cannot be joined to supply the wearer or the occasion",()=>{
  const q="What happened to the shoes I wore to my brother's graduation?";
  for (const answer of [
    "I wore new shoes to my brother's graduation. The heels broke.",
    "I helped with the catering. I wore my dancing shoes to my brother's graduation.",
    "At my brother’s graduation, I wore my dancing shoes and the heels came loose.",
  ]) expect(passageRelevant(q,answer),answer).toBeTrue();
  for (const other of [
    "I wore my brother's shoes to my graduation.",
    "I wore my shoes to my sister's graduation.",
    "I wore my shoes. To my brother's graduation I brought a banner.",
    "I wore those shoes to my brother's graduation. No, my mother wore them.",
    "I wore the shoes to my brother's graduation. Actually, it was my sister's graduation.",
    "I wore my shoes to my brother's graduation. I doubt that happened.",
    "My neighbor said: “I wore my shoes to my brother's graduation.”",
    "I don't recall who wore those shoes to my brother's graduation.",
    "I wore my shoes to my brother's graduation rehearsal.",
  ]) expect(passageRelevant(q,other),other).toBeFalse();
});

test("a related account of a loan cannot override a statement about who wore the item",()=>{
  const q="What was the little pin on the jacket Mum wore to the reception for?";
  expect(passageRelevant(q,"Mum borrowed my silk jacket for my brother's reception. I pinned a ribbon over a stain.")).toBeTrue();
  for (const text of [
    "Mum borrowed my silk jacket for the reception. I wore it instead.",
    "I borrowed Mum's silk jacket for the reception. She pinned the lining.",
    "Mum picked out my silk jacket for the reception. My aunt wore it to the reception.",
    "Mum borrowed a silk dress for the reception. I put a pin on my jacket.",
    "Mum borrowed my silk jacket for the ceremony. I wore it to the reception.",
    "Mum borrowed my silk jacket for the reception. I was mistaken.",
  ]) expect(passageRelevant(q,text),text).toBeFalse();
});

test("retain qualified descriptions and distinguish a preparation from a different garment",()=>{
  const q="Who mended the coat I wore to my recital?";
  expect(passageRelevant(q,"For my recital I got my green jacket out of storage. My aunt sewed up a tear.")).toBeTrue();
  expect(passageRelevant(q,"For my recital I got my green jacket out of storage. My aunt wore my coat.")).toBeFalse();
  expect(passageRelevant(q,"For my recital I got my green jacket out of storage. I left my coat at home.")).toBeFalse();
  const red="Who mended the red overcoat I wore to my recital?";
  expect(passageRelevant(red,"I wore my red coat to my recital. My aunt sewed up a tear.")).toBeTrue();
  expect(passageRelevant(red,"I wore my blue overcoat to my recital. My aunt fixed the red coat later.")).toBeFalse();
  expect(passageRelevant(red,"For my recital I got my green jacket out of storage. My aunt sewed up a tear.")).toBeFalse();
});
