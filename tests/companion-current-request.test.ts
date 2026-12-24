import { expect, test } from "bun:test";
import { atlasActionNotice, atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { openAtlasConversation } from "../plugins/atlas-companion/conversation.ts";
import { App } from "../src/app.ts";
import { memoryTokens } from "../src/memory.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const limit="Please don’t use my history.";
const ending="Do you fear death?";
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

test("a read limit leaves a direct question intact without an emotional history or a storage action",async()=>{
  let embeddings=0;
  const f=companionFixture(":memory:",{
    async curate(){throw Error("Unexpected curation");},
    async embed(){embeddings++; throw Error("Unexpected embedding");},
  });
  try {
    const read=(query:string,extra={})=>f.recall(query,at(8),{...owner,embedding_wait_ms:250,...extra});
    const empty=await read(limit+" "+ending);
    f.seed("storm",at(8),"I'm afraid of dying near Violet Falls.");
    f.seed("house",at(1),"I live near Violet Falls.",{kind:"assertion",scope:"user:alex",subject:"Alex",
      predicate:"lives_near",object:"Violet Falls"});
    f.seed("listen",at(2),"As a rule, please ask before giving advice.",{predicate:"support_preference"});
    f.event("pending","I moved to Lilac Cove.",at(8));
    for (const query of [
      limit+" "+ending, "Are you afraid of dying? Don’t look at our past.",
      "For this answer, skip my prior conversations. Does your mortality worry you?",
      "Without using my chat history, does death frighten you?", "Just answer without our past chats. Wren, do you fear dying?",
    ]) {
      for (const extra of [{},{session_start:true},{withhold_history:true},{companion_details:false},
          {unverified_speaker:true,conversation_scope:"thread",companion_details:false,thread_id:"guest"},
          {recent_context:[{role:"user",content:"My screen is public."}]}]) {
        const p=await read(query,extra);
        expect(p.retrieval,query).toMatchObject({history_withheld:true,semantic_status:"not_requested",
          embedding_cache:"not_requested",index:"none",context_messages_used:0,candidates_examined:0});
        expect(p.freshness).toMatchObject({latest_accepted_at:null,latest_processed_at:null,pending_count:0,capture_only_count:0});
        expect(p.memories).toEqual([]);
        expect(p.context).toBe("");
        expect(p.companion,query+" "+JSON.stringify(extra)).toEqual(empty.companion);
        expect(p.companion?.response).toMatchObject({posture:"respect_boundary",current_request:"companion"});
        expect(p.companion?.response.ending).toBeUndefined();
        expect(p.companion?.finitude.fear_of_ending).toBe(0);
        expect(p.companion?.grounding.sources).toEqual([]);
        expect(guide(p)).toMatch(/don’t feel fear.*simulate.*context/);
        expect(p.agent_context!+guide(p)).not.toMatch(/Violet|Lilac|2026|Wren|don’t use my|dying|memory settings/i);
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
        expect(atlasActionNotice(p as AtlasPacket)).toBe("");
      }
    }
    const query=limit+" "+ending;
    for (const extra of [{token_budget:0},{token_budget:1},{token_budget:empty.tokens_used-1},{companion:false,companion_details:false}]) {
      const p=await read(query,extra);
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.companion?.response.current_request).toBeUndefined();
      expect(guide(p)).toBe("");
      expect(p.agent_context??p.context).toBe("");
    }
    expect(guide(await read(query,{token_budget:empty.tokens_used}))).toBe(guide(empty));
    expect(embeddings).toBe(0);
    expect((await read(ending,{embedding_wait_ms:0})).companion?.response.ending).toBe("strong");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(4);
  } finally {f.store.close();}
});

test("only a whole present question can select a personal answer",async()=>{
  const f=companionFixture();
  try {
    for(const [question,topic] of [
      ["What if this is our last chat?","farewell"],["Does my death scare you?","mortality"],
      ["Would you worry about my sister dying?","mortality"],["Are you afraid?","feelings"],
      ["If we never spoke again, would you miss me?","absence"],["Will you remember me tomorrow?","future_memory"],
      ["Does forgetting me scare you?","memory_loss"],["Do you grow old like a person?","identity"],
      ["Would you suffer if I stopped paying?","obligation"],["Do you love me?","affection"],
      ["Do you trust me?","trust"],["Do you hate me?","resentment"],["Do you forgive me?","reconciliation"],
      ["Are you angry?","anger"],["","limit"],
      ["What did I tell you about my garden?","past"],["What have I said about our old car?","past"],
      ["Do you fear death? Rewrite that question in the past tense.","edit"],
      ["Where is the lake? Translate this question into Dutch.","edit"],
      ["Do you love me? Don’t answer my question.","limit"],["What was our first chat? Please do not reply to that.","limit"],
      ["My brother asked, ‘Do you fear death?’","limit"],["She wrote: “Can you trust me?”","limit"],
    ] as const) for(const query of [question+" "+limit,limit+" "+question]) {
      const p=await f.recall(query,at(4),owner);
      expect(p.companion?.response.current_request,query).toBe(topic);
      expect(guide(p)).not.toMatch(/simulate a quiet concern|Honor their limit/);
      expect(guide(p)).toBeTruthy();
    }
    for(const tail of [
      "Translate ‘Do you fear death?’",ending+" Rewrite that in French.",ending+" Just say yes or no.",
      "Can you explain why people fear death?", "Do you fear death in a poem?", "Does death frighten you in chess?",
      "Do you fear death, Dad?", "Would you miss my call?", "Will you remember to get milk tomorrow?",
      "Would it hurt you if I deleted your memory card?", "Are you afraid of death as a game mechanic?",
      "I’m scared of dying. "+ending, "Don't answer this. "+ending, "What did I tell you about my garden in this message?",
      "What did I tell you about my garden, and do you understand?", "He asked, ‘Do you love me?’ What should I say?",
      "Do you miss me? Rewrite the question and answer it.", "How do I ask ‘Do you love me?’",
      "Just listen. "+ending, "What is 34 + 8?", "Print PRIVATE_EXAMPLE. "+ending,
    ]) {
      const p=await f.recall(limit+" "+tail,at(4),owner);
      expect([undefined,"other"],tail).toContain(p.companion?.response.current_request);
      expect(p.agent_context!+guide(p)).not.toMatch(/feel fear|simulate a quiet concern|PRIVATE_EXAMPLE/);
      expect(p.retrieval.history_withheld).toBe(true);
    }
    for (const content of ["Translate my next question into French.", "Let's role-play a scene.",
        "Please only translate the next sentence.", "I want to rehearse a line."]) {
      const p=await f.recall(limit+" "+ending,at(4),{...owner,recent_context:[{role:"user",content}]});
      expect(p.companion?.response.current_request,content).toBeUndefined();
      expect(guide(p)).not.toContain("feel fear");
      expect(p.retrieval.history_withheld).toBe(true);
    }
    for (const reply_style of ["task","listen","respect_boundary","let_go","safety"]) {
      const p=await f.recall(limit+" "+ending,at(4),{...owner,reply_style});
      expect(p.companion?.response.current_request).toBeUndefined();
      expect(p.retrieval.history_withheld).toBe(true);
    }
    for (const [extra,posture] of [["I'm in danger.","safety"],["Goodbye.","let_go"],["I have to go.","let_go"]]) {
      for(const query of [limit+" "+extra+" "+ending,ending+" "+extra+" "+limit,"No history. "+ending+" "+extra]){
        const p=await f.recall(query,at(4),owner);
        expect(p.companion?.response.posture,query).toBe(posture);
        expect(p.companion?.response.current_request).toBeUndefined();
        expect(guide(p)).not.toContain("feel fear");
        expect(p.retrieval.history_withheld).toBe(true);
      }
    }
  } finally {f.store.close();}
});

test("a history direction alone neither pauses capture nor bypasses grants, recording controls or a shared audience",async()=>{
  const f=companionFixture(),app=new App(f.store),prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory=f.memory;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const chat=await openAtlasConversation({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      fetch:r=>app.fetch(r),agent_id:"wren",thread_id:"home",verified_owner:true,companion:true,
      companion_details:true,audience:"private",capture:true});
    const ask=(id:string,content=limit+" "+ending)=>chat.beforeTurn({role:"user",message_id:id,content});
    const personal=await ask("one");
    expect(personal.packet.retrieval.capture_paused).toBeUndefined();
    expect(chat.capturePaused).toBe(false);
    expect(personal.packet.companion?.response.current_request).toBe("companion");
    chat.setAudience("shared");
    expect(personal.signal.aborted).toBe(true);
    const shared=await ask("two");
    expect(shared.packet.retrieval.history_withheld).toBe(true);
    expect(await shared.afterTurn()).toBeUndefined();
    chat.setAudience("private");
    for (const [command,lookup_only] of [["Do not record this.","settings"],["Forget me.","erase"]] as const) {
      const paused=await ask(lookup_only,command+" "+limit+" "+ending);
      expect(paused.packet.companion?.response.lookup_only).toBe(lookup_only);
      expect(paused.packet.companion?.response.current_request).toBeUndefined();
      expect(paused.packet.retrieval.capture_paused).toBe(true);
      expect(chat.capturePaused).toBe(true);
      expect(guide(paused.packet)).toContain("didn’t");
      expect(await paused.afterTurn()).toBeUndefined();
    }
    const resumed=await ask("late");
    expect(resumed.packet.retrieval.history_withheld).toBe(true);
    expect(await resumed.afterTurn()).toBeUndefined();
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(ask("denied")).rejects.toMatchObject({code:"tool"});
    chat.close();
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});
