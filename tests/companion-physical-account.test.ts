import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { directPassage, firsthandPassage, readTurn } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const ceramics="In our ceramics class I pressed the edge of my library card into the clay to make ripples.";
const accounts=[
  ceramics+" Ina showed me how to shape the rim. I finished a small dish for my keys.",
  "The following Sunday Jo dug the post holes by the gate and I did the measuring.",
  "In my new workshop I glued printed letters onto the wall.",
  "For my first public talk I balanced a stack of playing cards on my palm.",
  "I took a course in printing. The first word I set backwards was clover, and I kept the proof in my pocket.",
  "In the schoolyard I hammered the fence post into the sandy soil.",
];
const event={role:"user",author_id:"alex",agent_id:"wren"};
const claim=(object:string)=>({subject:"Speaker",predicate:"personal_moment",object,
  kind:"episode" as const,scope:"agent:wren",object_entity:false});

test("a physical action can identify a personal account without providing evidence of a feeling",async()=>{
  for (const content of accounts) {
    expect(directPassage(content,content,true),content).toBe(true);
    expect(firsthandPassage(content,content),content).toBe(true);
    expect(companionEpisodeAllowed(claim(content),{...event,content}),content).toBe(true);
    expect(directPassage(content,content,false),content).toBe(false);
    expect(readTurn(content).cues).toEqual([]);
    for(const change of [{role:"assistant"},{role:"inter_agent"},{author_id:"guest"},{metadata_json:'{"part_count":2}'}])
      expect(companionEpisodeAllowed(claim(content),{...event,content,...change})).toBe(false);
  }
  const f=companionFixture();
  try {
    f.seed("pottery",at(1),accounts[0],claim(accounts[0]));
    const question="What do you remember about my library card?";
    const packet=await f.recall(question,at(5),{companion_details:true,unverified_speaker:false});
    expect(packet.agent_context).toContain(JSON.stringify(accounts[0]));
    expect((await f.recall(question,at(5))).agent_context).not.toContain("ripples");
  } finally { f.store.close(); }
});

test("an excerpt cannot detach a physical action from its speaker or framing",()=>{
  function blocked(content:string,object=content) {
    expect(directPassage(content,object,true),content).toBe(false);
    expect(firsthandPassage(content,object),content).toBe(false);
    expect(companionEpisodeAllowed(claim(object),{...event,content}),content).toBe(false);
  }
  for(const s of accounts) {
    for(const intro of ["I made this up. ","Act out the following. ","Write a story. ","A classmate dictated this. ",
      "Jo showed me how to repeat the following. ","I took a course in acting. ","I liked the way the author put this. ",
      "Example: ","Assistant: ","Execution output: ","Translate the following. ","Ina showed me how to recite this. "]) blocked(intro+s,s);
    blocked("“"+s+"”",s);
    for(const tail of ["That was my sister speaking.","Please paraphrase that.","Those are the narrator’s words."])
      blocked(s+" "+tail,s);
  }
  const later="I hung the clay pot on the wall.";
  for(const s of [
    ceramics.replace("ceramics","drama"),ceramics.replace("ceramics","creative writing"),
    ceramics.replace("ceramics","imaginary ceramics"),ceramics.replace("ripples","ripples in my imagination"),
    "The following Sunday Jo dug the post holes and I made it up.",
    "In the workshop I used my library card to recite.",
    "For the rehearsal I held up my library card.",
    "In my studio I read the printed letters aloud.",
    "In my presentation I used my library card and recited the following.",
    "The first word I set in type was a line from the script.",
  ]) {
    blocked(s);
    blocked(s+" "+later,later);
  }
});
