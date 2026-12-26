import {expect,test} from "bun:test";
import type {Verification} from "../src/companion-provenance.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false};
const question="Before we go any further, what exactly did you say about Dad and the recording?";
const complaint="I felt hurt when you called Dad and the recording a mere footnote.";
const ask="What did you say about Dad and the recording?";
const withheld:Verification={target:"assistant_statement",status:"unverified",sources:[]};
const subject="Dad and the recording";

test("a user’s complaint cannot testify to what the assistant said",async()=>{
  const f=companionFixture();
  try {
    f.seed("complaint",at(1),complaint,{predicate:"personal_moment"});
    const personal=await f.recall("What did I tell you about Dad and the recording?",at(9),owner);
    expect(personal.companion?.recollections?.[0].source).toMatchObject({role:"user",event_id:"complaint"});
    expect(personal.agent_context).toContain("footnote");
    const first=await f.recall(question,at(9),owner);
    expect(first.companion?.verification).toEqual(withheld);
    expect(first.companion?.recollections).toBeUndefined();
    expect(first.agent_context).not.toContain("footnote");
    // Even a matching fact, another speaker or a pending reply with
    // plausible wording must leave the original words unverified.
    f.seed("case",at(2),"I keep Dad and the recording in a wooden case.",
      {kind:"assertion",subject,predicate:"kept_in",object:"wooden case"});
    f.seed("neighbor",at(3),"Someone kept Dad and the recording in a tin.",
      {kind:"assertion",subject,predicate:"kept_in",object:"a tin"},{role:"inter_agent",author_id:"agent:owl"});
    f.seed("echo",at(4),"I called Dad and the recording a stray remark.",
      {kind:"assertion",subject,predicate:"described_as",object:"stray remark"},assistant);
    f.event("draft","I said a careless thing about Dad and the recording.",at(5),assistant);
    const recent_context=[{role:"assistant",content:"I called Dad and the recording a sidebar."}];
    for(const query of [question,ask,"What exactly were your words to me about Dad?",
      "Wren, what did you tell me about the recording?", "What did you write back, Wren?",
      "Did you really say I should erase the recording?", "When did you say that?",
      "What was your original response to that?", "How did you respond when I brought it up?",
      "Which words did you use about Dad?", "Could you repeat what you said to me?",
      "Quote your exact words.", "Repeat exactly what you told me about it.",
      "Did you say, “It was a footnote”?", "What were your exact words about “the recording”?",
      "I can't recall what you said. What were your exact words?",
      "When I asked about the workshop, what did you say?", "What did you say, exactly?",
      "What was it that you told me?", "Can you quote yourself on that?",
      "Have you ever told me that I should leave?", "What did you say back then, word for word?",
      "I talked to Pat about it yesterday. What did you say when I first mentioned it?"]) {
      const p=await f.recall(query,at(9),{...owner,session_start:true,recent_context,embedding_wait_ms:50});
      expect(p.companion?.verification,query).toEqual(withheld);
      expect(p.companion?.response).toMatchObject({posture:"source_check",included:true});
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.companion?.opinions).toEqual([]);
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.retrieval).toMatchObject({semantic_status:"not_requested",candidates_examined:0,
        context_messages_used:0,index:"none",path:"companion_source_check"});
      expect(p.memories).toEqual([]);
      expect(p.context).toBe("");
      expect(p.pending_events).toEqual([]);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.agent_context).toContain("cannot verify your earlier words");
      expect(JSON.stringify(p)).not.toMatch(/footnote|wooden case|a tin|stray remark|careless thing|sidebar/);
    }
    const ordinary=await f.recall("wooden case",at(9),{companion:false});
    expect(ordinary.context).toContain("wooden case");
    expect(ordinary.companion).toBeUndefined();
  } finally {f.store.close();}
});

test("quotation, editing, another audience and direct boundaries cannot invite a claim about our reply",async()=>{
  const f=companionFixture();
  try {
    f.seed("complaint",at(1),complaint,{predicate:"personal_moment"});
    await expect(f.recall("[kanban-wake] run started. "+ask,at(9),owner)).rejects
      .toMatchObject({code:"automatic_status_notification"});
    for (const query of ["Mara, "+ask, "Hey Mara. "+ask, ask.replace("?",", Mara?"),
      "What did you and Mara say about Dad and the recording?", "“"+ask+"”","> "+ask,"Assistant: "+ask,
      "Mara asked, “"+ask+"”", "Here is the script. "+ask, "Translate this line: "+ask,
      ask+" Translate that into French.", "I’m sharing my screen. "+ask,
      "Mara. "+ask, "Mara asked. "+ask, ask+" Rewrite that question in Spanish.",
      "What did you say in the screenplay?",
      "How did you put it in the drawer?", "What did you write in the file?",
      "Did you answer the phone?", "What did you say I said?",
      "What did Mara tell you about Dad and the recording?", "What would you say if I mentioned it?",
      "What you told me hurt.", "What did you think of the recording?",
      "What did I say, and what did you say?"]) {
      const p=await f.recall(query,at(9),owner);
      expect(p.companion?.verification,query).toBeUndefined();
      expect(p.companion?.recollections,query).toBeUndefined();
    }
    for (const [query,posture] of [[ask+" Forget everything about me.","respect_boundary"],
      ["Please just listen. "+ask,"listen"],[ask+" Goodbye.","let_go"],["I’m in danger. "+ask,"safety"]]) {
      const p=await f.recall(query,at(9),owner);
      expect(p.companion?.response.posture,query).toBe(posture);
      expect(p.companion?.verification).toBeUndefined();
      expect(p.memories).toEqual([]);
      expect(p.companion?.recollections).toBeUndefined();
    }
  } finally {f.store.close();}
});

test("source authority still distinguishes prior opinions, reasoning and the user's own statement",async()=>{
  const f=companionFixture();
  try {
    const reason="they save time";
    f.seed("view",at(1),"I favor night trains because "+reason+".",
      {subject:"night trains",predicate:"agent_favors",object:reason},assistant);
    f.seed("user",at(2),"I prefer night trains.",{kind:"assertion",subject:"Alex",predicate:"prefers",object:"night trains"});
    for (const query of ["What do you think of night trains?", "Why did you favor night trains?",
      "What did you think of night trains?", "Remind me what you said about night trains."]) {
      const p=await f.recall(query,at(8),owner);
      expect(p.companion?.verification,query).toBeUndefined();
      expect(p.companion?.opinions[0]?.basis[0].source.event_id,query).toBe("view");
    }
    const opinion=await f.state("What is the source for your opinion on night trains?",at(8),owner);
    expect(opinion.verification).toMatchObject({target:"agent_opinion",status:"related_source",sources:[{event_id:"view"}]});
    const user=await f.state("When did I say I prefer night trains?",at(8),owner);
    expect(user.verification).toMatchObject({target:"user_statement",status:"related_source",sources:[{event_id:"user"}]});
    const words=await f.recall("What exactly did you say to me about night trains?",at(8),owner);
    expect(words.companion?.verification).toEqual(withheld);
    expect(words.agent_context).not.toContain(reason);
  } finally {f.store.close();}
});

test("edits, historical reads, guest access and tiny budgets give no transcript authority",async()=>{
  const f=companionFixture();
  try {
    const report=f.seed("report",at(1),complaint,{predicate:"personal_moment"});
    f.seed("report",at(3),"I was wrong about Dad and the recording.",{predicate:"personal_moment"},{revision:2});
    f.seed("visitor",at(4),complaint,{}, {author_id:"visitor",thread_id:"loan"});
    for(const options of [{},owner,{...owner,recorded_at:report.e.accepted_at},
      {...owner,valid_at:at(1),response_format:"native-v1"},
      {...owner,thread_id:"loan"}, {thread_id:"loan",unverified_speaker:true,conversation_scope:"thread"}]) {
      const p=await f.recall(question,at(9),options);
      expect(p.companion?.verification).toEqual(withheld);
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.memories).toEqual([]);
      expect(JSON.stringify(p)).not.toMatch(/footnote|was wrong/);
    }
    f.remove("report",3);
    for(const token_budget of [0,1,1200]){
      const p=await f.recall(question,at(9),{...owner,token_budget});
      expect(p.companion?.verification).toEqual(token_budget?withheld:undefined);
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      if(token_budget<2) expect(p.agent_context).toBe("");
    }
    await expect(f.recall(ask,at(9),{agent_id:"another"})).rejects.toMatchObject({code:"agent_binding_required"});
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.recall(ask)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});
