import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const cases=[
  ["Which room did I find the missing postcard in?",
    "I found the missing postcard behind a drawer in the kitchen.",
    "I found the missing postcard behind an old drawer.",
    "I found the missing postcard and later searched the bedroom."],
  ["In which room did I hide my spare keys?",
    "I hid my spare keys under the radiator in the lounge.",
    "I hid my spare keys under a loose floorboard.",
    "I hid my spare keys behind a radiator. I hid my wallet in the dining room."],
  ["What room did we paint the rocking chair in?",
    "We painted the rocking chair in the attic.",
    "We painted the rocking chair in blue.",
    "We painted a table in the spare room. We painted the rocking chair white."],
  ["Which room did Noor and I discover the tin with my medals in?",
    "In the hallway, Noor and I discovered a tin with my medals in it.",
    "Noor and I discovered the tin with my medals behind a bookcase.",
    "Noor and I talked about the living room. I discovered the tin with my medals in the cellar."],
  ["In what room did I leave my violin?",
    "I left my violin in Room 214.",
    "I left my violin in a room.",
    "I left my violin on the chair while my sister waited in the music room."],
  ["After the move, which room did I find my violin in?",
    "After the move, I found my violin in the pantry.",
    "After the move, I found my violin in a case.",
    "I found my violin in the music room."],
] as const;

for(const [question,answer,partial,other] of cases) {
  test("a room must locate the same action and object for "+question,async()=>{
    const f=companionFixture();
    try {
      const offered:string[]=[];
      const reader={enabled:()=>true,async score({texts}:{texts:readonly string[]}) {
        offered.push(...texts);
        return texts.map(text=>text===answer?15:50);
      }};
      const add=(id:string,day:number,text:string)=>{
        const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
        expect(companionEpisodeAllowed(decision,e),text).toBeTrue();
      };
      const read=async(expected:string[],options={})=>{
        for(const compare of [undefined,reader]) {
          f.memory.reader=compare;
          const p=await f.recall(question,at(20),{valid_at:undefined,unverified_speaker:false,
            companion_details:true,token_budget:220,...options});
          expect(p.companion?.recollections?.map(row=>row.source.event_id)??[],question).toEqual(expected);
          expect(p.agent_context?.includes(answer)).toBe(expected.length===1);
          expect(p.agent_context).not.toContain(partial);
          expect(p.agent_context).not.toContain(other);
          expect(offered.filter(text=>text!==answer)).toEqual([]);
        }
      };
      add("answer",3,answer);
      await read(["answer"]);
      offered.length=0;
      await read([],{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"});
      await read([],{companion_details:false});
      await read([],{withhold_history:true});
      expect(offered).toEqual([]);
      add("partial",5,partial);
      add("other",4,other);
      await read(["answer"]);
      f.remove("answer");
      await read([]);
      f.remove("partial");
      await read([]);
      f.remove("other");
      add("incomplete",6,partial);
      await read([]);
    } finally { f.store.close() }
  });
}

test("a direct room description can precede or follow the action",()=>{
  const q="Which room did I find my old notebook in?";
  for(const answer of [
    "I found my old notebook in the living room.",
    "I found my old notebook under the kitchen sink.",
    "I found my old notebook in my sister's old bedroom.",
    "I found my old notebook in the room beside the lift.",
    "I found my old notebook in Room 302B.",
    "I found my old notebook in the spare room.",
    "I found my old notebook in the upstairs bedroom in our old house.",
    "I found my old notebook in the study. I found my wallet in the lobby.",
    "I found my old notebook in Room B at the hotel.",
    "I was in the study when I found my old notebook.",
    "I found my old notebook on the desk in my bedroom.",
    "I found my old notebook in a cupboard in the kitchen, then put it in my bag.",
    "In the attic I found my old notebook.",
    "Inside my office, I finally found my old notebook.",
    "I discovered my old notebook behind the dresser in the den.",
    "I found my old notebook. It was in the dining room.",
    "I found my old notebook. It was inside my office.",
  ]) expect(passageRelevant(q,answer),answer).toBeTrue();
  for(const text of [
    "I found my old notebook in a room.",
    "I found my old notebook in another room.",
    "I found my old notebook in that room.",
    "I found my old notebook in a different room.",
    "I found my old notebook in a large room.",
    "I found my old notebook in an old room.",
    "I found my old notebook in a photo in the lounge.",
    "I found my old notebook in the cabinet I repainted in the kitchen.",
    "I found my old notebook in a box from the kitchen.",
    "I was in the kitchen. I found my old notebook at the station.",
    "I was in the kitchen. I found my old notebook at the hotel.",
    "I was in the kitchen. I found my old notebook outside the bedroom.",
    "We were in the kitchen when I found my old notebook.",
    "I found my old notebook in the kitchen. I actually found it in the lounge.",
    "I found my old notebook in the kitchen. It was in the lounge.",
    "I found my old notebook in the kitchen. I meant the lounge.",
    "I found my old notebook in the kitchen. That was a joke.",
    "I found my old notebook in the kitchen. I found it in the lounge.",
    "I found my old notebook in the kitchen and I found my old notebook in the lounge.",
    "I found my old notebook. They were in the kitchen.",
    "I found my old notebook. It was in the kitchen after dinner.",
    "I found my old notebook in the kitchen or in the lounge.",
    "I found my old notebook in the kitchen. I found my old notebook in the lounge.",
    "I found my old notebook behind the door.",
    "I found my old notebook in the house.",
    "I found my old notebook near the bedroom.",
    "I found my old notebook outside the dining room.",
    "I found my old notebook in a bedroom furniture store.",
    "I found my old notebook in the bedroom section of the catalogue.",
    "I found my old notebook with a picture of the lounge.",
    "I found my old notebook. I went to the living room.",
    "I found my old notebook while my sister was in her bedroom.",
    "I found my old notebook and hid it in the living room.",
    "I moved the papers in the kitchen and found my old notebook later.",
    "I found my old notebook in a bag. I left the bag in the kitchen.",
    "I found my old notebook cover in the kitchen.",
    "I found my other old notebook in the kitchen.",
    "I found my sister's old notebook in the lounge.",
    "We found my old notebook in the basement.",
    "My brother and I found my old notebook in the basement.",
    "I looked for my old notebook in the kitchen.",
    "I didn't find my old notebook in the kitchen.",
    "I thought I found my old notebook in the kitchen.",
    "I found my old notebook in the kitchen. I was wrong.",
    "The script reads, ‘I found my old notebook in the kitchen.’",
  ]) for(const ordinary of [true,false]) expect(passageRelevant(q,text,ordinary),text).toBeFalse();
});

test("a shared discovery can describe a container by its contents",()=>{
  const q="Which room did Noor and I discover the tin with my medals in?";
  for(const text of [
    "Noor and I found my medals in a small tin in the cellar.",
    "Noor and I were in the living room. We found the tin with my medals inside a drawer.",
    "After the move, Noor and I emptied the cupboards. We cheered when we found my medals in a small tin behind a box in the attic.",
  ]) expect(passageRelevant(q,text),text).toBeTrue();
  for(const text of [
    "After the move, Noor and I emptied the cupboards. We cheered when we found my medals in a small tin behind a box.",
    "Noor and I emptied the cupboards. I found the tin with my medals in the cellar.",
    "Noor and I spoke to Ida. We found the tin with my medals in the cellar.",
    "Noor and I found a tin with my coins in the cellar.",
    "Noor and I found my medals in a shoe box in the cellar.",
    "Noor and I found his medals in the tin in the cellar.",
    "Noor and I found my medals. We saw a tin in the cellar.",
    "Noor and I found a tin. My medals were in the cellar.",
    "We found the tin with my medals in the cellar.",
  ]) expect(passageRelevant(q,text),text).toBeFalse();
});

test("a specified occasion must describe the discovery itself",()=>{
  const q="After the move, which room did I find my violin in?";
  expect(passageRelevant(q,"I found my violin in the music room after the move.")).toBeTrue();
  for(const text of [
    "I found my violin in the music room.",
    "Before the move, I found my violin in the music room.",
    "After the move, I decorated the kitchen. I found my violin in the music room.",
    "I found my violin in the music room and played it after the move.",
  ]) expect(passageRelevant(q,text),text).toBeFalse();
});

test("two different rooms stay ambiguous until one report is withdrawn",async()=>{
  const f=companionFixture();
  try {
    for(const [id,day,room] of [["first",2,"the attic"],["second",5,"the laundry room"]] as const)
      f.seed(id,at(day),"I found my violin in "+room+".",{predicate:"personal_moment"});
    const read=async()=>{
      const p=await f.recall("Which room did I find my violin in?",at(12),{
        valid_at:undefined,companion_details:true,unverified_speaker:false,
      });
      return p.companion?.recollections?.map(r=>r.source.event_id)??[];
    };
    expect(await read()).toEqual([]);
    const offered:string[]=[];
    f.memory.reader={enabled:()=>true,async score({texts}) {
      offered.push(...texts);
      return texts.map(text=>text.includes("attic")?50:15);
    }};
    expect(await read()).toEqual([]);
    expect(offered).toEqual([]);
    f.remove("second");
    expect(await read()).toEqual(["first"]);
    f.remove("first");
    expect(await read()).toEqual([]);
  } finally { f.store.close() }
});
