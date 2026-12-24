import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {readExperience,responseTurn} from "../src/companion-cues.ts";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {memoryTokens} from "../src/memory.ts";

const detail={companion_details:true,unverified_speaker:false};
test("asking for warmth can change the response without searching old stories or manufacturing a feeling",async()=>{
  const f=companionFixture();
  try {
    f.seed("ring",at(1),"The amber ring is in the violet box.",{kind:"assertion",subject:"Amber ring",predicate:"kept_in",object:"violet box"});
    f.seed("past",at(2),"I lost the amber ring at the orchard last spring and felt so alone.",{predicate:"personal_moment"});
    const check=()=>f.recall("Where is the amber ring?",at(5),detail);
    const baseline=await check();
    expect(baseline.context).toContain("violet box");
    const count=()=>f.store.one("SELECT count(*) n FROM memory_events").n;
    const before=count();
    for(const q of [
      "Could I get a virtual hug? I lost the amber ring.", "Wren, I could use a little warmth right now.",
      "Can you please say something reassuring?", "I’d appreciate a bit of comfort.", "I could do with a hug in words.",
      "Please give me some words of support.", "Be gentle with me, please.", "Please remind me I'm still a good dad.",
      "Please tell me I’m not a failure.", "I just need some encouragement.", "Say something kind to me.",
      "A short pep talk before I step on stage, please.", "Hype me up a little, Wren!",
      "Can I have a virtual hug please? 🫂", "A kind word would help.", "Talk to me gently for a while.",
      "I could use some encouragement while I wait. Could you do that?", "Remind me I can do this?",
    ]) {
      const packet=await f.recall(q,at(5),{...detail,recent_context:[{role:"user",content:"I lost the amber ring."}]});
      expect(packet.companion?.response,q).toMatchObject({posture:"comfort",included:true});
      expect(packet.companion?.turn,q).toMatchObject({intent:"connect",cues:[],comfort:"requested"});
      expect(packet.companion?.recollections?.length??0).toBe(0);
      expect(packet.companion?.relationship).toEqual(baseline.companion!.relationship);
      expect(readExperience(q,"user","wren").cues,q).toEqual([]);
      expect(packet.memories,q).toEqual([]);
      expect(packet.context,q).toBe("");
      expect(packet.agent_context,q).not.toMatch(/violet|orchard|amber|spring/);
      expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
    }
    expect(count()).toBe(before);
    expect((await check()).context).toEqual(baseline.context);
  } finally {f.store.close();}
});

test("a tentative acknowledgment leaves cause, emotion and the person's worth open",async()=>{
  const f=companionFixture();
  try {
    for(const q of [
      "I cried all the way home.", "I’m feeling so unlovable.", "I got in the car and sobbed the whole way back.",
      "I feel completely left out.", "That really stung more than I expected.", "I wish I could hug him one more time.",
    ]) {
      const reply=await f.recall(q);
      expect(reply.companion?.response.posture,q).toBe("comfort");
      expect(reply.companion?.turn.comfort,q).toBe("tentative");
      expect(reply.agent_context).toContain("without naming a feeling");
      expect(reply.companion?.grounding.sources).toEqual([]);
      expect((await f.recall(q,at(4),{token_budget:reply.tokens_used-1})).tokens_used).toBeLessThan(reply.tokens_used);
    }
    expect((await f.state("I’m in tears of joy.")).response.posture).toBe("celebrate");
    expect((await f.state("I’m in tears of relief.")).turn.cues).toEqual(["relief"]);
    for(const q of ["I cried with laughter.","I cried laughing.","I cried for joy.","I cried in the play.",
      "I cried because I was so relieved.","I am in tears from chopping onions."]) {
      expect((await f.state(q)).response.posture,q).not.toBe("comfort");
    }
  } finally {f.store.close();}
});

test("other speech, tasks and stronger requests retain their place",async()=>{
  const f=companionFixture();
  try {
    for(const q of [
      "I need some kind words for a sympathy card.", "What if I could use a hug?", "She said ‘I need a hug.’",
      "Please be gentle with me, Mira.", "I need a hug. I'm saying that as one of my characters.",
      "I could use a hug. Do you remember what I told you about the ring?",
      "I feel left out of the quote? Please fix the transcript.", "Please write a song. Be gentle with me.",
      "Could I get a hug in words? The line needs work.", "My brother cried all the way home.",
      "I need you to tell me I'm not going to die.", "Tell me I won't lose my job.",
      "Can you comfort me in the scene?", "I need a hug. That was my daughter speaking.",
      "Can you do that for me?", "Have a hug.", "Warmth", "Give me a pep talk for the school team.",
      "Translate ‘cheer me up’ for me.", "Could I get the word count for this pep talk?",
      "Please send me a reminder while I wait.", "One of the boys asked, ‘Can I get a pat on the back?’",
    ]) expect(responseTurn(q,undefined,"wren").comfort,q).toBeUndefined();
    for(const [q,posture] of [
      ["Please just listen. I could use some kind words.","listen"],
      ["I could use a hug. Goodbye.","let_go"],
      ["Please don't remember this. Can you say something reassuring?","respect_boundary"],
    ]) expect((await f.state(q)).response.posture,q).toBe(posture);
    for(const reply_style of ["task","listen"] as const)
      expect((await f.state("I could use a hug.",at(3),{reply_style})).response.posture).toBe(reply_style);
  } finally {f.store.close();}
});

test("questions about being hurt or missing friends invite care without guessing a feeling or a cause",async()=>{
  const f=companionFixture();
  try {
    f.seed("unrelated",at(1),"I wonder why he hit me at Cobalt Station.",{predicate:"personal_moment"});
    for (const [comfort,queries] of [
      ["harm",["I wonder why he hit me.", "I wonder why he hit me?", "Why did she slap me?", "My partner punched me last night.",
        "Wren, why does he keep hitting me?", "They hit me again. Was it my fault?", "I was assaulted."]],
      ["friendship",["I wonder why I don’t have friends.", "I don't have any close friends.", "Why can't I make friends?"]],
    ] as const) for (const q of queries) {
      const p=await f.recall(q,at(3),detail);
      expect(p.companion?.turn,q).toEqual({intent:"connect",direct:true,comfort,cues:[]});
      expect(p.companion?.response.posture,q).toBe("comfort");
      expect(p.retrieval,q).toMatchObject({history_withheld:true,index:"none",candidates_examined:0});
      expect(p.agent_context,q).not.toMatch(/Cobalt|curios|explore/);
      expect(atlasTurnInstructions(p as AtlasPacket),q).toMatch(comfort==="harm" ? /did not deserve/ : /don’t know why/);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(readExperience(q,"user","wren").cues,q).toEqual([]);
    }
    const q="I wonder why he hit me?";
    for (const extra of [{session_start:true},{withhold_history:true},{token_budget:0},{companion:false,companion_details:undefined},
      {conversation_scope:"thread",unverified_speaker:true,companion_details:false}]) {
      const packet=await f.recall(q,at(3),{...detail,...extra,embedding_wait_ms:75});
      expect(packet.retrieval).toMatchObject({history_withheld:true,semantic_status:"not_requested"});
      expect(packet.memories).toEqual([]);
      expect(packet.companion?.grounding.sources??[]).toEqual([]);
      expect(packet.freshness.latest_accepted_at).toBeNull();
    }
    const tiny=await f.recall(q,at(3),{...detail,token_budget:1});
    expect(atlasTurnInstructions(tiny as AtlasPacket)).toBe("");
  } finally { f.store.close(); }
});

test("a partial line, a hypothetical or someone else's experience cannot establish a personal hurt",async()=>{
  for (const q of ["He hit me up.", "He hit me a high fly ball.", "He beat me at chess.",
    "I wonder why he hit me during the match.", "Why did he punch me in the game?", "She kicked me out of the group.",
    "The news hit me.", "She never hit me.", "Did she hit me?", "He hit me?", "What if he hit me?",
    "I wonder why he hit her.", "Why did my friend slap him?", "Why don't I have friends listed on my profile?",
    "Translate ‘Why did he hit me?’", "‘He hit me.’", "He hit me. That's a line from a play.",
    "Rewrite the next line. He hit me.", "My friend asked, why don't I have friends?", "I wonder why I like puzzles."])
    expect(responseTurn(q,undefined,"wren").comfort,q).toBeUndefined();
  const f=companionFixture();
  try {
    for (const [q,posture] of [
      ["He hit me. I’m not safe.","safety"], ["He hit me. Please just listen.","listen"],
      ["Don’t use my history. Why did he hit me?","respect_boundary"],
    ]) expect((await f.state(q)).response.posture,q).toBe(posture);
    for (const [role,content] of [["assistant","We’re rehearsing a scene. Read the next line back to me."],
      ["user","I’m writing a novel. Here’s my next line."],["user","We're playing dodgeball right now."]]) {
      const staged=await f.recall("I wonder why he hit me.",at(2),{...detail,recent_context:[{role,content}]});
      expect(staged.companion?.response.posture).toBe("task");
      expect(atlasTurnInstructions(staged as AtlasPacket)).toBe("");
    }
    const separate=await f.recall("My partner hit me.",at(2),{...detail,
      recent_context:[{role:"user",content:"We're playing dodgeball right now."}]});
    expect(separate.companion?.turn.comfort).toBe("harm");
    const screen=await f.recall("I wonder why he hit me.",at(2),{...detail,
      recent_context:[{role:"user",content:"I'm sharing my screen."}]});
    expect(screen.retrieval.history_withheld).toBe(true);
    expect(screen.companion?.response.posture).toBe("comfort");
  } finally { f.store.close(); }
});
