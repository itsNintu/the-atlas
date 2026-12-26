import {expect,test} from "bun:test";
import {atlasTurnInstructions,practicalGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {readExperience} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const vent="Can I vent? My manager ignored me. I'd like some advice. How should I respond?";
const worry="I'm nervous about my speech. Could you give me one tip?";

test("a quoted or assigned practical request stays out of the host's reply instructions",async()=>{
  const f=companionFixture();
  try {
    for (const query of [vent,worry]) for (const content of [
      "Hello!", "The following is a quotation.", "Check the grammar of my next message.",
    ]) for (const ack of [[],[{role:"assistant",content:"Okay."}]]) {
      const recent_context=[{role:"user",content},...ack];
      const p=await f.recall(query,at(5),{...owner,recent_context});
      expect(p.retrieval.history_withheld,content).toBeTrue();
      const guide=atlasTurnInstructions(p as AtlasPacket);
      if (content==="Hello!") expect(guide).toBe(practicalGuidance.guide);
      else {
        expect(guide,content).not.toBe(practicalGuidance.guide);
        expect(p.agent_context,content).not.toContain(practicalGuidance.tone);
      }
    }
  } finally {f.store.close()}
});

test("punctuation inside a complaint cannot pull an incidental location into a request for advice",async()=>{
  const f=companionFixture();
  try {
    f.seed("room",at(1),"My colleagues are in the bronze room.",
      {kind:"assertion",subject:"Alex",predicate:"colleagues",object:"in the bronze room"});
    for (const companion of [true,false]) {
      const options={...owner,companion,companion_details:companion};
      expect((await f.recall("Where are my colleagues?",at(5),options)).context).toContain("bronze room");
      for (const join of [" and ",", and ",", but "," — "]) {
        const query="Can I vent? I stayed late"+join+"my colleagues took all the credit. Actually, I want advice. How should I respond?";
        const p=await f.recall(query,at(5),options);
        expect(p.context,query).toBe("");
        expect(p.retrieval.history_withheld,query).toBeTrue();
        expect(p.memories,query).toEqual([]);
        if (companion) expect(atlasTurnInstructions(p as AtlasPacket),query).toBe(practicalGuidance.guide);
      }
    }
  } finally {f.store.close()}
});

test("show me can introduce several lines to translate or edit without assigning affection to the speaker",async()=>{
  const f=companionFixture();
  try {
    const words="I miss you. I love you.";
    expect(readExperience(words,"user","wren").cues).toContain("affection");
    for (const [i,task] of ["Show me how to say this in French:", "Please show me how to punctuate this:"].entries()) {
      const query=task+" "+words;
      const p=await f.recall(query,at(5),owner);
      expect(atlasTurnInstructions(p as AtlasPacket),query).toBe("");
      expect(readExperience(query,"user","wren").cues,query).not.toContain("affection");
      const {decision,e}=f.seed("text-"+i,at(1),query);
      expect(companionEpisodeAllowed(decision,e),query).toBeFalse();
    }
  } finally {f.store.close()}
});
