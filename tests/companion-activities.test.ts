import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { directPassage, readExperience } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const accounts=[
  ["I waited with my sister at the clinic. I read the bus times out loud to cover the noise from the generator.",
    "What did I do about the noise from the generator?"],
  ["In the station passage, I played an old tune on my violin. Yuki, the night porter, offered me some tea.",
    "Who offered me tea when I played my violin?"],
  ["For our final concert in the passage before it closed, we played a march on the drums. Mara handed us a water bottle.",
    "What did Mara hand us at our concert?"],
  ["For my first art show at the café I hung the prints myself. My father came over with a hammer and fixed the wooden stand.",
    "What do you remember about my first art show?"],
];
const event={role:"user",author_id:"alex",agent_id:"wren"};
const claim=(object:string)=>({kind:"episode" as const,subject:"Speaker",predicate:"personal_moment",object,scope:"agent:wren"});
const allowed=(content:string,object=content)=>companionEpisodeAllowed(claim(object),{...event,content});

test("a purpose or physical setting can distinguish an action from a quotation",async()=>{
  const f=companionFixture();
  try {
    for (const [i,[content]] of accounts.entries()) {
      expect(allowed(content),content).toBe(true);
      expect(directPassage(content,content,false,"wren")).toBe(false);
      expect(readExperience(content,"user","wren").cues).toEqual([]);
      for (const wrong of [{role:"assistant"},{author_id:"guest"},{agent_id:"another"},{metadata_json:'{"part_count":2}'}])
        expect(companionEpisodeAllowed(claim(content),{...event,...wrong,content})).toBe(false);
      f.seed("activity"+i,at(i+1),content,claim(content));
    }
    const owner={companion_details:true,unverified_speaker:false};
    for (const [i,[content,query]] of accounts.entries()) {
      const packet=await f.recall(query,at(10),owner);
      expect(packet.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["activity"+i]);
      expect(packet.agent_context).toContain(JSON.stringify(content));
      expect((await f.recall(query,at(10))).agent_context).not.toContain(content);
      f.remove("activity"+i);
      expect((await f.recall(query,at(10),owner)).companion?.recollections).toBeUndefined();
    }
  } finally {f.store.close();}
});

test("a whole activity remains subject to the source's speaker, framing and consent",()=>{
  for (const [body] of accounts) {
    for (const before of ["The narrator dictated this. ","A line from a play. ","I made this up. ",
      "I sat with my acting coach in the studio. ","Assistant: ","Translate this. ","Please keep it private. "])
      expect(allowed(before+body,body),before).toBe(false);
    for (const after of [" Please forget this.", " That was my sister speaking.", " Translate the previous line.",
      " I made that up.", " I take that back.", " That's a quote from a novel."])
      expect(allowed(body+after,body),after).toBe(false);
    expect(allowed("“"+body+"”",body)).toBe(false);
    const direct="I trust you with my decisions.";
    expect(allowed(direct)).toBe(true);
    expect(allowed(body+" "+direct,direct)).toBe(false);
    expect(directPassage(body+" "+direct,direct,false,"wren")).toBe(false);
  }
  for (const body of [
    "I read the script aloud to pass the time.",
    "I read the following aloud to keep Dad company.",
    "I read the scores aloud to pass the time aloud to you.",
    "I read those words out loud to drown out the noise.",
    "In the following passage I played the trumpet.",
    "In the passage, I played my violin.",
    "In the subway passage I played the part of the narrator.",
    "For the school art show, I hung the pictures in my imagination.",
    "For my first photo show in the play, I hung the pictures myself.",
  ]) {
    expect(allowed(body),body).toBe(false);
    const other="I played the flute after class.";
    expect(allowed(body+" "+other,other),body).toBe(false);
  }
});
