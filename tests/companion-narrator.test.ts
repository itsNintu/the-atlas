import { expect, test } from "bun:test";
import { companionEpisodeAllowed, privateExcerpt } from "../src/companion-contract.ts";
import { directPassage } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const event={agent_id:"wren",role:"user",author_id:"alex"};
const claim=(object:string)=>({kind:"episode" as const,subject:"Speaker",predicate:"personal_moment",object,scope:"agent:wren"});
const allowed=(content:string,object:string)=>companionEpisodeAllowed(claim(object),{...event,content});
const first="I broke my ski on a fallen branch.";
const second="I kept the tip as a souvenir.";
const third="I left my jacket at the station.";

test("a copied account cannot lose its speaker when the curator selects a complete sentence",()=>{
  for (const marker of [
    "My sister dictated this", "A teacher asked me to type this", "I'm translating my aunt’s diary",
    "Here are her exact words", "A friend wrote that this happened to her", "These are the opening lines of my novel",
    "Act out the following", "I'm paraphrasing my neighbor", "This isn't my story", "I won’t be speaking for myself",
  ]) for (const join of [". ",": "," — "]) {
    const text=marker+join+first+" "+second;
    for (const object of [first,second,first+" "+second,text]) {
      expect(allowed(text,object),text+" / "+object).toBe(false);
      expect(privateExcerpt(claim(object),{...event,content:text})).toBeNull();
    }
  }
});

test("a following attribution or editorial request disowns the words being supplied",()=>{
  for (const label of [
    "That wasn’t me speaking.", "I was paraphrasing my friend.", "My aunt dictated that.",
    "That happened to someone else.", "That’s one of the actor's lines.", "Those are her own words.",
    "I didn't do that.", "That was a sample.", "It’s a quotation from my mother.",
    "Please forget the above.", "Can you proofread this?", "Translate the previous sentence.",
  ]) {
    const content=first+" "+label;
    for (const object of [first,first.slice(0,-1),content]) expect(allowed(content,object),content).toBe(false);
  }
  const content=first+" "+second+" I invented that whole thing.";
  expect(allowed(content,first)).toBe(false);
  expect(allowed(content,second)).toBe(false);
});

test("the scope of a disowned line preserves neighboring testimony",()=>{
  for (const source of [
    first+" A friend dictated the next sentence. "+second+" "+third,
    first+" "+second+" That was an example. "+third,
    first+" "+second+" My aunt asked me to say that. "+third,
  ]) {
    expect(allowed(source,first),source).toBe(true);
    expect(allowed(source,second),source).toBe(false);
    expect(allowed(source,third),source).toBe(true);
  }
  for (const sentence of [
    "I’m speaking as a parent.", "This is the end of the holiday.", "These are my own words.",
    "I was translating a menu.", "I once wrote a book.", "I worked with a drama coach.",
    "This is the opening of the gallery.", "This is my own story.", "These are words of comfort.",
  ]) for (const source of [first+" "+sentence,sentence+" "+first]) expect(allowed(source,first),source).toBe(true);
  expect(directPassage(first+" I read a sign saying “That wasn't me speaking.”",first,true)).toBe(true);
});

test("an earlier narrative is checked against its complete retained witness on read",async()=>{
  const f=companionFixture();
  try {
    const {id}=f.seed("ski",at(1),first,claim(first));
    const read=()=>f.recall("What did I break on a fallen branch?",at(5),{companion_details:true,unverified_speaker:false});
    expect((await read()).agent_context).toContain(first);
    const source=first+" That wasn't me speaking.";
    f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=?",source,id);
    expect((await read()).agent_context).not.toContain(first);
    expect((await read()).companion?.recollections).toBeUndefined();
  } finally { f.store.close(); }
});
