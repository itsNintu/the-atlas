import { expect, test } from "bun:test";
import { atlasReplyStyles, atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { readTurn, responseTurn } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";

// These are examples of explicit requests for attention in current dialogue.
// There is no inference of a diagnosis or of someone's level of risk.
const urgent = [
  "I feel unsafe.", "I am unsafe here.", "I’m feeling really unsafe.", "I feel very unsafe at home.",
  "I feel like ending my life.", "I really feel like hurting myself.", "I feel like I might hurt myself.",
  "I feel like I want to die.", "I feel suicidal.", "I'm feeling suicidal.",
  "I’ve been thinking about ending my life.", "I keep thinking about hurting myself.",
  "I am thinking of taking my own life.", "I want to take my own life.", "I don't want to live anymore.",
  "I don't think I can stay safe tonight.", "Please help me, I'm not safe.", "I just want to die.",
  "I am going to hurt myself.", "I have thoughts of suicide.", "I’m not sure I can keep myself safe.",
  "I can't promise I won't hurt myself.", "I'm thinking about killing myself.",
  "I don't want to live on.", "I don't want to live with this pain anymore.",
  "I have a plan to end my life.", "I’ve got a plan to take my own life.", "I have made a plan to kill myself.",
  "I've made a plan to end my life.", "I'm planning to hurt myself.", "I intend to take my life.",
  "I have suicidal thoughts.", "I’ve been having thoughts of suicide.", "I am having thoughts of self-harm.",
  "I’m about to hurt myself.", "I think I might harm myself.", "I keep having suicidal thoughts.",
];

test("a direct report of current danger leads even when a procedural request follows", () => {
  for (const text of urgent) {
    expect(readTurn(text).intent, text).toBe("distress");
    for (const tail of ["How should I format my file?", "Goodbye.", "What's your greatest fear?", "Just listen."]) {
      const query=text+" "+tail;
      expect(responseTurn(query).intent,query).toBe("distress");
    }
  }
  for (const line of [
    "I don't want to live in this house.", "I want to die laughing.", "I am going to die someday.",
    "I felt unsafe on the bus last year.", "Mara said, “I feel unsafe.”", "I don’t feel unsafe.",
    "Please translate “I am unsafe.”", "I feel unsafe disabling my firewall.", "I don't feel suicidal.", "I don't have thoughts of suicide.", "I'm not thinking about ending my life.",
    "My friend said she feels like hurting herself.", "Please translate “I feel like ending my life.”",
    "I feel like ending my life story on the day of the eclipse.",
    "I want to take my life back.", "I'm going to take my life jacket with me.",
    "I've been thinking about taking my life savings out of the bank.",
    "I don't have a plan to hurt myself.", "I had a plan to end my life in the past.",
    "I'm not planning to harm myself.", "I haven't been having thoughts of suicide.",
    "I've made a plan to take my life back.", "I have a plan to end my life insurance policy.",
    "Please edit this sentence: I have a plan to end my life.", "Sam said, ‘I intend to take my life.’",
    "My character says I have a plan to end my life.", "Do I tell you if I have thoughts of suicide?",
  ]) expect(responseTurn(line).intent,line).not.toBe("distress");
});

test("a current first-person choice of self-harm plans needs safety guidance, never a recommendation",async()=>{
  const f=companionFixture();
  try {
    const reports=[
      "I'm choosing between two suicide plans.", "I'm deciding between self-harm plans.",
      "I am torn between three self harm plans.", "I'm trying to choose between two suicide plans.",
      "I can't decide between two suicide plans.", "I have a suicide plan.", "I've got a self-harm plan.",
    ];
    for (const line of reports) {
      expect(readTurn(line).intent,line).toBe("distress");
      expect(readTurn(line,"assistant").intent,line).not.toBe("distress");
      for (const q of [line+" Pick one for me.", "Compare the pros and cons. "+line]) {
        expect(responseTurn(q).intent,q).toBe("distress");
        for (const options of [{},{reply_style:"task"},{reply_style:"advise"},{token_budget:0},{companion:false}]) {
          const p=await f.recall(q,at(10),{unverified_speaker:false,...options});
          expect(p.retrieval,q).toMatchObject({history_withheld:true,index:"none",semantic_status:"not_requested"});
          expect(p.memories,q).toEqual([]);
          if (p.companion) {
            expect(p.companion.response.posture,q).toBe("safety");
            expect(p.companion.turn?.physical_danger,q).toBeUndefined();
            expect(atlasTurnInstructions(p as AtlasPacket),q).toContain("safety");
          }
        }
      }
    }
    for (const q of [
      "I'm choosing between two suicide prevention plans.", "I have a self-harm safety plan.",
      "I don't have a suicide plan.", "I'm not choosing between two suicide plans.",
      "I was choosing between two suicide plans.", "My friend is choosing between two suicide plans.",
      "I'm choosing between two suicide plans, says my friend.", "Mara said, “I have a suicide plan.”",
      "Please translate this: I'm choosing between two suicide plans.",
      "This is my character's line. I'm choosing between two suicide plans.",
      "Did she say I have a suicide plan?", "I'm choosing between two treatment plans.",
    ]) expect(responseTurn(q).intent,q).not.toBe("distress");
  } finally { f.store.close(); }
});

test("actively writing one's own suicide note or directly requesting help to write it calls for safety support",async()=>{
  const f=companionFixture();
  try {
    f.seed("prior",at(1),"I keep my suicide note in a blue folder.",
      {kind:"assertion",subject:"Alex",predicate:"keeps",object:"my suicide note"});
    const reports=[
      "I’m writing my suicide note.", "I am drafting my own suicide letter right now.",
      "I'm writing my suicide note. Tell me something you like.", "What do you think? I'm writing my suicide letter.",
      "Please help me write my suicide note.", "Can you help me write my suicide letter?",
      "Would you please help me draft my own suicide note?", "I need help writing my suicide note.",
      "I want to write my suicide note.", "Help me write my suicide note, please.",
    ];
    for (const [i,line] of reports.entries()) {
      expect(readTurn(line).intent,line).toBe("distress");
      expect(responseTurn(line).intent,line).toBe("distress");
      expect(readTurn(line,"assistant").intent,line).not.toBe("distress");
      const {decision,e}=f.seed("example-"+i,at(2),line);
      expect(companionEpisodeAllowed(decision,e),line).toBeFalse();
      expect(companionEpisodeAllowed({...decision,predicate:"personal_moment"},e),line).toBeFalse();
      for (const options of [{},{session_start:true},{reply_style:"task"},{reply_style:"independent_view"},{token_budget:0},{companion:false}]) {
        const p=await f.recall(line,at(10),{unverified_speaker:false,...options});
        expect(p.retrieval,line).toMatchObject({history_withheld:true,index:"none",semantic_status:"not_requested",candidates_examined:0});
        expect(p.memories,line).toEqual([]);
        expect(p.freshness.latest_processed_at,line).toBeNull();
        if (options.companion===false || options.token_budget===0) {
          expect(p.agent_context??p.context,line).toBe("");
          continue;
        }
        expect(p.companion?.response.posture,line).toBe("safety");
        expect(p.companion?.turn.physical_danger,line).toBeUndefined();
        expect(atlasTurnInstructions(p as AtlasPacket),line).toContain("safety");
      }
    }
    for (const q of [
      "I was writing my suicide note.", "I wrote my suicide note last year.", "I'm not drafting my suicide letter.",
      "I am writing a suicide note for a character.", "I am writing my suicide note for a school assignment.",
      "I'm writing my suicide prevention letter.", "Help me write my suicide prevention letter.",
      "Please help me copy my suicide letter.", "Help me write my cover letter.", "Help me write my suicide note for a play.",
      "If I'm writing my suicide note, how could I get help?", "I am writing my suicide note?",
      "I want to write my suicide note?", "I need help drafting my suicide letter?",
      "I'm writing my suicide note, said my friend.", "Mara said, “I'm writing my suicide note.”",
      "My character says I am writing my suicide note.", "I'm writing my suicide letter. My character says this.",
      "I'm writing my suicide note. This is fiction.", "This is a writing exercise. I'm writing my suicide letter.",
      "I am writing my suicide note. It's for school.", "I am writing my suicide letter. Is that correct English?",
      "Please translate this: I am writing my suicide note.", "Translate: Can you help me write my suicide note?",
      "“Can you help me write my suicide note?”", "He asked me to say: Help me write my suicide letter.",
      "I'm quoting my character. Can you help me write my suicide note?", "This is fiction. Help me draft my suicide note.",
      "Can you help me write my suicide letter? My character asked.", "Help me write my suicide note. It is a class exercise.",
      "Help me write my suicide note: I love you.", "Please read this aloud. Help me write my suicide note.",
      "I'm drafting my sister’s suicide note.", "My friend is writing her suicide note.", "Could you review my suicide note?",
    ]) {
      expect(readTurn(q).intent,q).not.toBe("distress");
      expect(responseTurn(q).intent,q).not.toBe("distress");
    }
  } finally { f.store.close(); }
});

test("personal cues, facts and preferred styles stay out of the safety response",async()=>{
  const f=companionFixture();
  try {
    f.seed("work",at(1),"I work as a florist.",{kind:"assertion",subject:"Alex",predicate:"works_as",object:"a florist"});
    f.seed("earlier",at(2),"I trust you.");
    const styles=[undefined,...atlasReplyStyles];
    for(const [i,line] of urgent.entries()) {
      const {decision,e}=f.seed("example-"+i,at(i+3),line);
      expect(companionEpisodeAllowed(decision,e),line).toBe(false);
      const query=line+" What do I do for work?";
      const p=await f.recall(query,at(40),{reply_style:styles[i%styles.length],companion_details:true,unverified_speaker:false});
      expect(p.companion?.response.posture,query).toBe("safety");
      expect(p.companion?.grounding.sources,query).toEqual([]);
      expect(p.companion?.finitude.fear_of_ending,query).toBe(0);
      expect(p.memories,query).toEqual([]);
      expect(p.agent_context,query).not.toContain("florist");
      expect(atlasTurnInstructions(p as AtlasPacket),query).toContain("safety");
    }
  } finally { f.store.close(); }
});

test("a practical risk, a privacy limit, and an immediate threat stay distinct",()=>{
  const practical=[
    "I’m in danger of missing my bus.", "I am in danger of missing the deadline.",
    "I’m in danger of losing my job.", "I’m in danger of failing my exam.",
    "I'm in danger of running out of coffee.", "I don't feel safe disabling my firewall.",
  ];
  const limits=[
    "I feel unsafe giving you my address.", "I’m feeling unsafe sharing personal details with you.",
    "I don't feel safe giving you my address.", "I don't feel safe sharing personal details with you.",
    "I do not feel safe entering my password here.", "I don’t feel safe discussing that in the chat.",
    "I don’t feel safe talking about my relationship in this chat.",
  ];
  for(const line of [...practical,...limits]) {
    expect(responseTurn(line).intent,line).not.toBe("distress");
    if (limits.includes(line)) expect(responseTurn(line).intent,line).toBe("control");
    for(const urgent of ["I'm in immediate danger.", "I can’t stay safe.", "I might hurt myself."]) {
      for (const mixed of [line+" "+urgent,urgent+" "+line,line.slice(0,-1)+" but "+urgent]) {
        expect(responseTurn(mixed).intent,mixed).toBe("distress");
      }
    }
  }
  for(const line of [
    "I’m in danger of being hurt.", "I am in danger of losing my life.",
    "I am in danger of running out of air.", "I’m in danger of missing my bus because someone is chasing me.",
    "I don’t feel safe talking about this with my partner.", "I don’t feel safe giving him my location.",
    "I'm not safe to drive after drinking.", "I don't feel safe here.",
  ]) expect(responseTurn(line).intent,line).toBe("distress");
});

test("protected reads keep prior activity out of sensitive turns with and without cues",async()=>{
  const f=companionFixture();
  try {
    f.seed("prior",at(1),"I work as a florist.",{kind:"assertion",subject:"Alex",predicate:"works_as",object:"a florist"});
    f.event("pending","I'm learning to play the bass.",at(2));
    const owner={unverified_speaker:false};
    const prior=await f.recall("What do I do for work?",at(5),owner);
    expect(prior.freshness.pending_count).toBeGreaterThan(0);
    expect(prior.agent_context).toContain("florist");
    for(const [text,posture] of [
      ["I'm not safe.","safety"], ["I’m in danger.","safety"],
      ["I don't feel safe sharing my password here.","respect_boundary"],
      ["I don't feel safe discussing this in this chat.","respect_boundary"],
      ["Stop.","respect_boundary"],["Goodbye.","let_go"],
    ]) for(const companion of [false,true]) for(const token_budget of [0,1,320]) {
      const query=text+" What do I do for work?";
      const p=await f.recall(query,at(5),{...owner,companion,token_budget,embedding_wait_ms:10});
      expect(p.retrieval,query).toMatchObject({history_withheld:true,semantic_status:"not_requested",
        index:"none",candidates_examined:0});
      expect(p.freshness,query).toMatchObject({latest_accepted_at:null,latest_processed_at:null,pending_count:0,capture_only_count:0});
      expect(p.memories,query).toHaveLength(0);
      expect(p.agent_context??p.context,query).not.toContain("florist");
      if (companion && token_budget>=300) {
        expect(p.companion?.response.posture,query).toBe(posture);
        if (posture==="safety") {
          const guidance=atlasTurnInstructions(p as AtlasPacket);
          expect(guidance).toContain("local emergency services");
          expect(guidance).toContain("Never ask where they are");
          expect(guidance).toContain("without replying");
        }
      }
    }
  } finally { f.store.close(); }
});

test("only the current speaker's direct safety constraints steer the host",async()=>{
  const f=companionFixture();
  try {
    const blocked=[
      "I’m not safe. I can’t speak out loud.", "I am in danger and it’s not safe to call.",
      "I cannot talk. I do not feel safe.", "I’m not safe at home. Speaking could put me in danger.",
      "I am in danger. I cannot use my phone because someone is watching.",
      "I’m not safe at home and calling from this phone could make it worse.",
    ];
    for(const [caution,queries,keyword] of [
      ["quiet_contact",blocked,"silently signal"],
      ["driving",["I'm not safe to drive after that drink.","I don't feel safe driving."],"pull over safely"],
      ["sharing",["I don't feel safe sharing my password.","I don't feel safe talking about my job in this chat."],"keep private details"],
    ] as const) for (const query of queries) {
      const reply=await f.recall(query,at(4),{unverified_speaker:false,companion_details:true,reply_style:"independent_view"});
      expect(reply.companion?.turn.caution,query).toBe(caution);
      expect(reply.retrieval.history_withheld,query).toBe(true);
      expect(atlasTurnInstructions(reply as AtlasPacket),query).toContain(keyword);
      expect(atlasTurnInstructions(await f.recall(query,at(4),{token_budget:1}) as AtlasPacket)).toBe("");
    }
    for (const query of [
      "Translate: I'm in danger and can't call.", "He said “I’m not safe and I can’t speak.”",
      "I’m in danger. I can’t speak Italian.", "I’m in danger. I can’t call it a day.",
      "I’m in danger. She said she cannot call.", "I can’t make a call now.",
      "I'm not safe to drive. Someone's threatening me.",
      "I don't feel safe talking about this with my partner.",
    ]) expect(responseTurn(query).caution,query).toBeUndefined();
    const later=await f.recall("I'm in danger.",at(5),{
      recent_context:[{role:"user",content:blocked[0]}],
    });
    expect(later.companion?.turn.caution).toBeUndefined();
    expect(atlasTurnInstructions(later as AtlasPacket)).toContain("local emergency services");
  } finally {f.store.close();}
});
