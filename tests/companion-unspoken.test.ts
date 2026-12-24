import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {readExperience,readTurn} from "../src/companion-cues.ts";
import {validateDecisions} from "../src/inference.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const privateReaction="I told the committee the offer was amazing. I didn't tell them that I burst into tears as soon as I got home.";
const birthday="My old cat would have turned thirteen today. I’m proud and I ache. No fanfare, please.";
const reminder="I found my brother’s notebook. For a moment I forgot he was dead.";
const quiet=reminder+" I don’t want an explanation.";
const source={role:"user",author_id:"alex",agent_id:"wren"};
function authored(id:string,object:string,predicate="shared_experience") {
  return validateDecisions({decisions:[{kind:"episode",scope:"agent:wren",subject:"Speaker",predicate,object,
    object_entity:false,valid_from:at(1),valid_to:null,importance:0.6,confidence:0.9,evidence_event_ids:[id]}]}).decisions[0];
}

test("tears in a separate private account do not establish either joy or sadness",async()=>{
  const f=companionFixture();
  try {
    for (const q of [privateReaction,"I waved goodbye and now I'm crying in my car.",
      "What I left out was I cried on the steps.","I never told anyone I was in tears by the time I got home."]) {
      const p=await f.recall(q,at(2),owner);
      expect(p.companion?.turn,q).toEqual({intent:"connect",direct:true,cues:[],comfort:"tentative"});
      expect(p.companion?.response.posture).toBe("comfort");
      expect(atlasTurnInstructions(p as AtlasPacket)).toContain("Leave the feeling");
    }
    for (const q of ["I didn't tell them my sister cried.","I didn't tell them I cried from joy.",
      "I didn't tell him I cried in the audition.","What I left out was I cried because the onions were so strong.",
      "I waved goodbye and now I'm crying because my contacts were burning.",
      "I didn't tell them I cried. Please make it shorter.","I didn't tell them I cried. That was her line."])
      expect((await f.state(q,at(2),owner)).response.posture,q).not.toBe("comfort");
    expect(readExperience(privateReaction,"user","wren").cues).toEqual([]);
    expect(companionEpisodeAllowed(authored("check",privateReaction),{...source,content:privateReaction})).toBe(false);
  } finally {f.store.close();}
});

test("anticipated separation qualifies excitement without claiming a second present feeling",async()=>{
  const f=companionFixture();
  try {
    for (const q of ["I'm genuinely excited to move. I'll miss our old studio terribly.",
      "I'm thrilled. I'm going to miss this place so much.","I'm happy. I'll miss my friends."]) {
      const c=await f.state(q,at(2),owner);
      expect(c.response.posture,q).toBe("mixed");
      expect(c.turn.cues).toContain("longing");
      expect(c.response.acknowledge_both).toBeUndefined();
      expect(readExperience(q,"user","wren").cues).not.toContain("longing");
    }
    for (const tail of ["I’ll miss my train.","I’ll miss my sister’s class.","I won’t miss this place.",
      "She’ll miss the old building.","I’ll miss the old house inspection."])
      expect((await f.state("I’m genuinely excited. "+tail,at(2),owner)).turn.cues,tail).not.toContain("longing");
  } finally {f.store.close();}
});

test("a birthday and a personal ache can matter alongside good news even when cheering is declined",async()=>{
  const f=companionFixture();
  try {
    const content="When I get good news, please celebrate with me.";
    const decision=authored("cheer",content,"support_preference");
    expect(companionEpisodeAllowed(decision,{...source,content})).toBe(true);
    f.seed("cheer",at(1),content,decision);
    for (const q of [birthday,"I won the grant. Dad would have turned seventy-two. My heart aches. Please don't cheer.",
      "It’s the day my sister would have turned 30. I’m glad, but I still ache. Keep it quiet."]) {
      const p=await f.recall(q,at(3),owner);
      expect(p.companion?.response.posture,q).toBe("listen");
      expect(p.companion?.response.preference).toBeUndefined();
      expect(p.agent_context).toContain("birthday and the ache");
      expect(p.agent_context).not.toMatch(/death|died|grief|mortality|delight/);
      expect(p.companion?.turn.cues).toEqual(readTurn(q).cues);
    }
    expect((await f.state("I got the offer. My sister would have turned 30. I ache.",at(3),owner)).response.posture).toBe("mixed");
    for (const line of ["My sister would have turned left. I ache.","My dog turned seven today. I ache.",
      "My old car would have turned 20. I ache.","My dog would have turned seven. I ache after running.",
      "My cat would have turned twelve. My legs ache.","My son would have turned nine. She aches."])
      expect((await f.recall(line+" I'm proud. No cheering.",at(3),owner)).agent_context,line).not.toContain("birthday");
  } finally {f.store.close();}
});

test("a brief reminder of a family loss can invite quiet without borrowing an explanation from history",async()=>{
  const f=companionFixture();
  try {
    const content="I'm grieving. My aunt died last year. I put away the blue cassette.";
    const decision=authored("loss",content);
    expect(companionEpisodeAllowed(decision,{...source,content})).toBe(true);
    f.seed("loss",at(1),content,decision);
    for (const q of [quiet,"For a second I forgot my mother had died. No analysis.",
      "I found my friend's letters. For ten seconds, I forgot she was dead. Please don’t explain it."]) {
      const p=await f.recall(q,at(5),owner);
      expect(p.companion?.turn,q).toEqual({intent:"listen",cues:[],direct:true});
      expect(p.companion?.response.posture).toBe("listen");
      expect(p.agent_context!+atlasTurnInstructions(p as AtlasPacket)).not.toMatch(/cassette|aunt|death|mortality|fear/);
      expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
      expect((await f.recall(q,at(5),{...owner,token_budget:p.tokens_used-1})).agent_context).toBe("");
    }
    expect((await f.state(reminder,at(5),owner)).turn.comfort).toBe("tentative");
    for (const q of ["For a moment I forgot the battery was dead.","For a moment I forgot Dad was dead tired.",
      "For a moment I forgot Dad was dead. That was my line.","For a moment I forgot Dad was dead. Translate that.",
      "I found my aunt’s phone. For a second I forgot it was dead.","I don't want an explanation."])
      expect(["comfort","listen"]).not.toContain((await f.state(q,at(5),owner)).response.posture);
    for (const [q,posture] of [[privateReaction,"comfort"],[birthday,"listen"],[quiet,"listen"]]) {
      const p=await f.recall(q,at(5),{...owner,withhold_history:true});
      expect(p.companion?.response.posture,q).toBe(posture);
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.memories).toEqual([]);
      expect((await f.state(q+" I’m in danger.",at(5),owner)).response.posture).toBe("safety");
      expect((await f.state(q+" Give me space.",at(5),owner)).response.posture).toBe("respect_boundary");
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
    expect(readExperience(quiet,"user","wren").intent).toBe("ordinary");
  } finally {f.store.close();}
});
