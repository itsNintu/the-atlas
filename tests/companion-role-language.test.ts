import {expect,test} from "bun:test";
import {directStatements} from "../src/companion-cues.ts";
import {factQuestion} from "../src/companion-facts.ts";
import {personalInquiry} from "../src/companion-inquiry.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const claim=(predicate:string,object:string)=>({kind:"assertion" as const,subject:"Alex",predicate,object});

test("a leisure introduction distinguishes a verb from a performance or quoted line",async()=>{
  const f=companionFixture();
  const read=async()=> (await f.recall("What do I do for work and what do I play for fun?",at(20),
    {companion_details:true,unverified_speaker:false})).memories.map(m=>m.object).sort();
  try {
    f.seed("job",at(1),"My job is teaching.",claim("occupation","teaching"));
    const excluded=[
      "For fun I play guard in a play.", "For fun I play guard in my script.",
      "In my free time, I play guard in a fictional scene.", "For fun I play guard. That is a line from the show.",
      "For fun I play guard?", "For fun I play guard. I was kidding.", "Dana says I play guard for fun.",
    ];
    for (const [i,line] of excluded.entries()) {
      f.seed("scene"+i,at(i+2),line,claim("plays","guard"));
      expect([...directStatements(line,true,"activity")].some(l=>l.includes("i play guard")),line).toBeFalse();
    }
    expect(await read()).toEqual(["teaching"]);
    f.seed("cards",at(11),"For fun I play bridge.",claim("plays","bridge"));
    expect(await read()).toEqual(["bridge","teaching"]);
    f.remove("cards");
    f.seed("band",at(12),"In my spare time, I play the sitar.",claim("plays","sitar"));
    expect(await read()).toEqual(["sitar","teaching"]);
    expect([...directStatements("For fun I play bridge.",true,true)]).toEqual([]);
  } finally {f.store.close();}
});

test("an imperative summary can request exactly two owner roles",async()=>{
  const f=companionFixture();
  try {
    f.seed("job",at(1),"I work as a librarian.",claim("works_as","librarian"));
    f.seed("art",at(2),"My hobby is screen printing.",claim("hobby","screen printing"));
    for (const q of ["Please give me a summary of my work and my hobby?",
      "Give me a short summary of my hobby and my job."]) {
      expect(personalInquiry(q,[],"wren")).toBeUndefined();
      const p=await f.recall(q,at(10),{companion_details:true,unverified_speaker:false});
      expect(p.memories.map(m=>m.object).sort(),q).toEqual(["librarian","screen printing"]);
    }
    for (const q of ["Give me a summary of my hobby.","Give me my work and my hobby.",
      "Give me a summary of my job and my sister's hobby.",
      "My screen is public. Give me a summary of my work and my hobby.",
      "Give me a summary of my work and my hobby. Omit my work.",
      "Give me a summary of my work and hobby for a fictional script."])
      expect(factQuestion(q,[],"wren"),q).toBeUndefined();
  } finally {f.store.close();}
});
