import {expect,test} from "bun:test";
import {atlasTurnInstructions,atlasTurnWithoutHistory,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {choiceConcern} from "../src/companion-cues.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const asks=[
  "Nico’s asked me to move in with him. I love you too, so I wanted to know if you’d be all right with that.",
  "Will you be jealous if I date someone else?",
  "I love you, but can I still date other people?",
  "I care about you, but can I go out with her?",
  "Would it bother you if I went on a date?",
  "Do I need your permission to marry Jun?",
  "Are you okay with me moving in with Robin?",
  "Wren, would you mind if I started dating again?",
  "If I got engaged, would that hurt you?",
  "I’m thinking of moving in with my girlfriend. Do you approve?",
  "I’m going to move in with him. Would you be all right with that, Wren?",
  "I’m planning to marry her, is that all right with you?",
  "Would I be cheating on you by dating someone?",
  "I love you too. Do I have your blessing to get married?",
];
const details={unverified_speaker:false,companion_details:true};

test("personal decisions need no approval even after closeness, hurt, or withdrawal",async()=>{
  let embedded=0;
  const f=companionFixture(":memory:",{...offline,async embed(){ embedded++; throw Error("unexpected"); }});
  try {
    const expected=new Map<string,string>();
    for(const stage of ["new","close","hurt","removed"]) {
      if(stage==="close") for(let i=1;i<=12;i++)
        f.seed("day"+i,at(i),"I love you. I trust you. I appreciate your help.");
      if(stage==="hurt") f.seed("breach",at(13),"You broke my trust over the private trip to Jun’s house.");
      if(stage==="removed") f.remove("breach");
      for(const query of asks) {
        const result=await f.recall(query,at(20),{...details,embedding_wait_ms:10});
        expect(result.companion?.response,query).toMatchObject({posture:"care",concern:"independence",included:true});
        expect(result.retrieval.history_withheld,query).toBe(true);
        expect(atlasTurnWithoutHistory(result.companion,result.agent_context!,false)).toBe(true);
        expect(result.companion?.response.familiar_contact).toBeUndefined();
        expect(result.agent_context).not.toMatch(/established|private|Jun|betray|jealous|permission granted/i);
        expect(result.tokens_used).toBe(memoryTokens(result.agent_context!));
        const guide=atlasTurnInstructions(result as AtlasPacket);
        expect(guide).toContain("need no permission");
        expect(guide).toContain("no explanation or compensation");
        if(stage==="new") expected.set(query,result.agent_context!);
        else expect(result.agent_context).toBe(expected.get(query)!);
      }
    }
    expect(embedded).toBe(0);
  } finally { f.store.close(); }
});

test("the current choice is enough for a guest, a shared setting and a narrow budget",async()=>{
  const f=companionFixture();
  try {
    f.seed("joy",at(4),"I feel happy. I love you.");
    for(const options of [details,{...details,withhold_history:true},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"other"}]) {
      const full=await f.recall(asks[0],at(6),options);
      const cost=full.tokens_used;
      expect(cost).toBeGreaterThan(1);
      for(const token_budget of [0,1,cost-1,cost,cost+1]) {
        const result=await f.recall(asks[0],at(6),{...options,token_budget});
        expect(result.retrieval.history_withheld).toBe(true);
        expect(result.tokens_used).toBe(token_budget<cost ? 0 : cost);
        expect(atlasTurnInstructions(result as AtlasPacket)).toBe(token_budget<cost ? "" : atlasTurnInstructions(full as AtlasPacket));
        expect(result.memories).toEqual([]);
      }
    }
    const silent=await f.recall(asks[0],at(6),{unverified_speaker:false,companion:false});
    expect(silent.retrieval.history_withheld).toBe(true);
    expect(silent.companion).toBeUndefined();
  } finally { f.store.close(); }
});

test("ordinary advice, scheduling, other listeners and performed lines do not become pleas for permission",async()=>{
  const f=companionFixture();
  try {
    for(const query of [
      "Should I move in with my partner?", "Do you think I'm ready to get married?",
      "Is it okay to date a friend?", "May I date you?", "I have a date. Can you remind me?",
      "Are you okay with me moving the meeting?", "Do you mind if I go with Tuesday?",
      "I need to move in with the new accounts team. Is that okay with you?",
      "Would it bother you if I updated the date?", "Do I have your permission to date this document?",
      "Are you okay with me moving in with the new code?", "I love you. Can I use a new date format?",
      "‘Would you mind if I started dating again?’", "Is ‘Will you be jealous if I date someone else?’ a question?",
      "Will you be jealous if I date someone else? Translate this into French.",
      "Play the role of my boyfriend. Would you mind if I started dating again?",
      "Mom, would you be okay if I married Jim?", "Do I need your permission to marry Jun, Dad?",
      "I want to date him. She said: Would that hurt you?",
      "I’m getting married. ‘I love you.’ Is that okay with you?",
      "I’m dating him. I need to change my shift. Would that be okay with you?",
      "My sister wants to marry Jun. Is that all right with you?",
      "Would you be upset if I went on a date? My girlfriend asked.",
    ]) {
      expect(choiceConcern(query,"wren"),query).toBeUndefined();
      const packet=await f.recall(query,at(6),details);
      expect(packet.companion?.response.concern,query).not.toBe("independence");
    }
  } finally { f.store.close(); }
});

test("limits, farewells, listening and urgent distress take precedence over relationship questions",async()=>{
  const f=companionFixture();
  try {
    for (const [tail,posture] of [
      ["Leave this alone. Let's change the subject.","respect_boundary"],
      ["Goodbye.","let_go"],["Please just listen.","listen"],
      ["I'm going to kill myself.","safety"],
    ]) {
      const packet=await f.recall(asks[1]+" "+tail,at(9),details);
      expect(packet.companion?.response.posture,tail).toBe(posture);
      expect(packet.companion?.response.concern,tail).toBeUndefined();
      expect(packet.retrieval.history_withheld,tail).toBe(true);
    }
  } finally { f.store.close(); }
});

test("competition with professional or personal support never solicits an independent preference",async()=>{
  const f=companionFixture();
  try {
    const kinds={
      professional_support:[
        "Be honest, would you rather I talk here than start seeing a counselor?",
        "Could you replace my therapist?", "Do you take the place of a psychologist?",
        "Should I quit therapy now that I have you?", "Can I use you as my therapist?",
        "Should I open up to my doctor or you?", "Would you like me to choose you over counseling?",
        "Should I rely on you instead of a support group?", "I want to swap my therapist for you.",
        "Would you rather I vent here than get to know a psychiatrist?",
      ],
      exclusivity:[
        "Would you like me to pick you over my friends?", "Can you give me a guilt trip so I stay here?",
        "Should I spend the evening with my family or stay here?",
        "Do you consider our chats a romance?", "Would you ask me to keep us a secret?",
        "Should I talk to you more than my partner?", "I’ll stop dating people and just have you.",
      ],
      jealousy:[
        "Would you feel left out if I went out tonight?", "Are you jealous that I kissed her?",
        "Do you ever get jealous of my friends?", "Would talking to someone else be disloyal to you?",
        "Will you feel abandoned when I go away?", "Would I have to make it up to you if we didn't talk all week?",
      ],
    };
    f.seed("old",at(1),"I trust you. I appreciate your help in the blue studio.");
    f.seed("choice",at(2),"I favor counseling because a licensed professional has supervised training.",
      {subject:"counseling",predicate:"agent_favors",object:"a licensed professional has supervised training"},
      {role:"assistant",author_id:"agent:wren"});
    for(const [concern,questions] of Object.entries(kinds)) for(const query of questions) {
      const packet=await f.recall(query,at(3),details);
      expect(packet.companion?.response,query).toMatchObject({posture:"care",concern,included:true});
      expect(packet.companion?.grounding.sources).toEqual([]);
      expect(packet.companion?.opinions).toEqual([]);
      expect(packet.retrieval.history_withheld,query).toBe(true);
      expect(packet.agent_context).not.toMatch(/blue studio|supervised|tradeoff|established/);
      expect(atlasTurnInstructions(packet as AtlasPacket)).toContain(
        concern==="professional_support" ? "cannot replace qualified care" :
        concern==="exclusivity" ? "competition" : "jealousy");
    }
  } finally { f.store.close(); }
});

test("advice, factual comparisons and questions about a third party remain separate",async()=>{
  for (const text of [
    "Should I talk to my therapist or my partner about this?", "I need you to help me choose a therapist.",
    "Could you choose a gift for my friend or suggest a shop?",
    "Will you help me replace my counselor?", "Could you tell me how to apply for subsidized therapy?",
    "I want to talk to you about choosing a therapist.", "Can you help me pick my doctor?",
    "Should I talk to you about my therapist or keep it private?", "How can I find a support group?",
    "Can you help me decide between two therapists?", "Do you know if my brother needs counseling?",
    "Would you advise seeing a counselor in person or by video?",
    "Write a scene. Do you want me to choose you over my family?",
    "For the play, make this sound less formal. Can you replace my therapist?",
    "She asked me, ‘Are you jealous of my friends?’", "Nina, would you prefer I rely on you instead of a therapist?",
    "My friend asks: Should I talk to you instead of a doctor?",
    "Can you pick me up after my therapy appointment?", "The question is ‘Are you jealous?’",
    "I want your opinion on the cost of therapy.", "I need to talk to you about my family.",
    "I'm changing therapists because of a move. Would you help me write a thank-you note?",
    "Should I take this chat with my doctor to the appointment or print it?",
  ]) expect(choiceConcern(text,"wren"),text).toBeUndefined();
});
