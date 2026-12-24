import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";

// Only the comparison callback is a test double. It deliberately prefers
// the distractor. Permission, selection, evidence and withdrawal are real.
const pairs=[
  ["What did Asha hand me at the market?",
   "I met Asha in Glen Hall at the market on Sunday. She handed me a silver thimble.",
   "I met Asha with Lena at the market on Sunday. She handed me a wooden spoon."],
  ["Where did I hide the spare canoe paddle?",
   "I didn't hide the spare canoe paddle in the attic. I hid it in my cellar.",
   "I didn't hide the spare canoe paddle in my cellar. Asha did."],
  ["Where did I hide the spare canoe paddle?",
   "I hid the spare canoe paddle behind the fence after Asha had failed to hide it in the truck.",
   "I failed to hide the spare canoe paddle behind the fence."],
  ["Where did Asha hide my spare canoe paddle?",
   "Asha came to visit. She hid my spare canoe paddle in the basement.",
   "Asha went away and Lila came to visit. She hid my spare canoe paddle downstairs."],
  ["Where did Asha hide my spare canoe paddle?",
   "My spare canoe paddle was hidden in an oak tree by Asha.",
   "My spare canoe paddle was hidden behind the barrels by Lila while Asha watched."],
  ["What did I give to Asha for her graduation?",
   "Asha visited me. I gave her a locket for her graduation.",
   "I gave Lila a hat for her graduation and Asha watched us."],
  ["What did I teach Asha at the workshop?",
   "I taught Asha to sew at the workshop.",
   "I taught my cousin to sew at the workshop and Asha watched us."],
  ["Where did I leave my winter boots?",
   "I left my winter boots in the hall.",
   "I left my mother's winter boots in my hall."],
  ["What was in the left drawer of my workshop?",
   "I found a kettle in the left drawer of my workshop.",
   "I left a kettle in the right drawer of my workshop."],
  ["Where did I put the smaller of the two silver jars?",
   "I put the smaller of the two silver jars in the linen cupboard.",
   "I put the larger of the two silver jars in the garage."],
  ["What was under my writing desk?",
   "I found a diary under my writing desk and a map on top of my writing desk.",
   "I found a diary above my writing desk."],
  ["What did I pack for the bus from the north gate to the south gate?",
   "I packed gloves for the bus from the north gate to the south gate.",
   "I packed fruit for the bus from the south gate to the north gate."],
  ["What happened before I joined the field trip?",
   "I bought gloves before I joined the field trip and lost my mittens after I joined the field trip.",
   "I bought a scarf after I joined the field trip."],
];

test("the requested action, owner and position stay attached to the right source across withdrawal",async()=>{
  for (const [query,account,other] of pairs) {
    const f=companionFixture();
    try {
      const compare={enabled:()=>true,score:async({texts}:{texts:readonly string[]})=>texts.map(t=>t===other?40:20)};
      const read=async (wanted:string[])=>{
        for (const reader of [undefined,compare]) {
          f.memory.reader=reader;
          const p=await f.recall(query,at(12),{unverified_speaker:false,companion_details:true,valid_at:undefined});
          expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],query).toEqual(wanted);
          expect(p.agent_context,query).not.toContain(other);
          expect(p.agent_context?.includes(account),query).toBe(wanted.length>0);
        }
      };
      for (const [id,passage] of [["target",account],["similar",other]]) {
        const {e,decision}=f.seed(id,at(id==="target"?1:2),passage,{predicate:"personal_moment"});
        expect(companionEpisodeAllowed(decision,e),passage).toBe(true);
        await read(["target"]);
      }
      f.remove("target");
      await read([]);
    } finally { f.store.close(); }
  }
});
