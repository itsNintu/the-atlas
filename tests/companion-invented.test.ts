import {expect,test} from "bun:test";
import {companionEpisodeAllowed,privateExcerpt} from "../src/companion-contract.ts";
import {directPassage,directStatements,readExperience} from "../src/companion-cues.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

const moment="I wrote my cousin's initials on my first kite.";
const trust="I trust you with my appointment book.";
const past="I was terrified before my driving test.";
const reason="pupils hear each other";
const view="I favor smaller classes because "+reason+".";
const opinion={subject:"smaller classes",predicate:"agent_favors",object:reason};
const details={companion_details:true,unverified_speaker:false};
const examples=[
  {claim:moment,decision:{predicate:"personal_moment"}},
  {claim:trust},{claim:past},
  {claim:view,decision:opinion,speaker:assistant},
];

test("explicit inventions do not supply a private episode, feeling, relationship cue or assistant stance",()=>{
  const f=companionFixture();
  try {
    for (const [i,{claim,decision,speaker}] of examples.entries()) {
      const row=f.seed("genuine-"+i,at(i+1),claim,decision,speaker);
      expect(companionEpisodeAllowed(row.decision,row.e)).toBe(true);
      const introductions=[
        "Here is a fabricated event.", "Here’s a made‑up memory.", "I made up this memory.",
        "I just invented the following.", "This is a hypothetical.", "The next sentence isn’t true.",
        "I’m making this up.", "Someone else's words.", "The following account is fictional.",
        "I am inventing this as an example.", "An imaginary event follows.", "Everything below is made up.",
      ];
      const withdrawals=[
        "I made that up.", "Actually, I fabricated it.", "I invented this memory.",
        "That last part was a lie.", "That was an invented story.", "Everything I just said is fictional.",
        "That didn’t actually happen.", "I made the whole thing up.", "I invented that for an exercise.",
      ];
      for (const content of [...introductions.map(lead=>lead+" "+claim),...withdrawals.map(end=>claim+" "+end)]) {
        const source={...row.e,content};
        expect(companionEpisodeAllowed(row.decision,source),content).toBe(false);
        expect(privateExcerpt(row.decision,source),content).toBeNull();
        if (!speaker) expect(companionEpisodeAllowed({...row.decision,object:content},source),content).toBe(false);
      }
    }
    const invented="I love you. You broke my trust. I made it all up.";
    expect(readExperience(invented,"user","wren").cues).toEqual([]);
    expect(directPassage(invented,"I love you.",false,"wren")).toBe(false);
    expect(directPassage("Here is a fabricated event. "+"The wind blew. ".repeat(250)+moment,moment,true)).toBe(false);
  } finally {f.store.close();}
});

test("a local disclaimer preserves independent disclosures and discussion of creative work",()=>{
  for(const source of [
    moment+" The next sentence isn't true. "+trust+" "+past,
    moment+" "+trust+" I made that up. "+past,
  ]) {
    expect(directPassage(source,moment,true)).toBe(true);
    expect(directPassage(source,trust,false,"wren")).toBe(false);
    expect(directPassage(source,past,false,"wren")).toBe(true);
    const turn=readExperience(source,"user","wren");
    expect(turn.cues).not.toContain("trust");
    expect(turn.reported).toContain("anxiety");
  }
  for(const real of [
    "I made up my mind to write a book.", "We fabricated a steel bicycle.", "I made up with my aunt.",
    "I made up a story for the ferry ride.", "I invented a memory game.", "We discussed invented traditions.",
    "I didn't invent that.", "I plan to write a novel about an imaginary town.", "I will write a story tomorrow.",
    "I collect stories about fabricated events.", "I made up the bed yesterday.", "I didn't make this up.",
    "I have a draft called “I made this up”.","I made up this schedule.",
  ]) {
    const source=real+" "+trust;
    expect(directPassage(source,trust,false,"wren"),source).toBe(true);
    expect(readExperience(source,"user","wren").cues,source).toContain("trust");
  }
  const plans="I planned to write a novel. It never happened.";
  expect([...directStatements(plans,true,true)]).toContain("i planned to write a novel");
  const worry="I was afraid my train would crash. That never happened.";
  expect(readExperience(worry,"user","wren").reported).toContain("anxiety");
});

test("a retained legacy witness is checked again at recall, before and after raw expiry",async()=>{
  const f=companionFixture();
  try {
    for(const [i,{claim,decision,speaker}] of examples.entries()) {
      const source="Here is a fabricated event. "+claim;
      const selected=claim===past || claim===moment ? {...decision,object:claim} : decision;
      const {id,e}=f.seed("old-"+i,at(1+i),source,selected,speaker);
      // Emulate supports approved before this check, including a whole
      // shared_experience and decisions clipped to just one passage.
      f.store.run("UPDATE memory_supports SET excerpt=? WHERE event_pk=? AND memory_id=?",source,e.id,id);
    }
    const check=async()=>{
      for(const query of ["When did we first talk?","How has our relationship changed?","How did I feel before my driving test?",
          "What did I write on my first kite?","What do you think of smaller classes?"]) {
        const p=await f.recall(query,at(9),details);
        expect(p.companion?.grounding.independent_experiences,query).toBe(0);
        expect(p.companion?.reflection?.observations??[],query).toEqual([]);
        expect(p.companion?.opinions,query).toEqual([]);
        expect(p.agent_context,query).not.toMatch(/initials|appointment|terrified|pupils|2026-01/);
      }
    };
    await check();
    f.store.run("UPDATE memory_events SET accepted_at='2000-01-01T00:00:00.000Z'");
    f.memory.retain();
    f.memory.retain();
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_supports WHERE excerpt IS NOT NULL").n).toBe(examples.length);
    await check();
  } finally {f.store.close();}
});
