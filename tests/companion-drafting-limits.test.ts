import { expect, test } from "bun:test";
import { atlasActionNotice, atlasTurnInstructions, atlasTurnWithoutHistory, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { openAtlasConversation } from "../plugins/atlas-companion/conversation.ts";
import { App } from "../src/app.ts";
import { memoryTokens } from "../src/memory.ts";
import { at, companionFixture, offline } from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);
const note="Write a note asking my teacher for another day. Keep the move private.";

test("a constrained draft uses a fixed cue without history, embedding or any of the excluded words",async()=>{
  let embeddings=0;
  const f=companionFixture(":memory:",{...offline,async embed(){embeddings++;throw Error("Unexpected embedding");}});
  try {
    const ask=(query:string,extra={})=>f.recall(query,at(6),{...owner,embedding_wait_ms:200,...extra});
    const empty=await ask(note);
    f.seed("place",at(1),"I live in Spruce Cove.",{kind:"assertion",scope:"user:alex",subject:"Alex",predicate:"lives_in",object:"Spruce Cove"});
    f.seed("care",at(2),"I trust you.");
    f.event("pending","I moved to Silver Lake.",at(3));
    for (const query of [note,"Help me decline a reunion invitation without giving a reason.",
        "Could you write my neighbor a thank-you card? Don't mention Spruce Cove.",
        "I passed my test. Write a caption for my photo. Leave my age out of it.",
        "Draft a two-line announcement for the orchestra.",
        "Help me tell them I’ll be late. Just the words.",
        "Draft a message to my team. Omit PRIVATE_EXAMPLE."]) {
      for (const opts of [{},{session_start:true},{withhold_history:true},
          {unverified_speaker:true,companion_details:false,conversation_scope:"thread",thread_id:"guest"},
          {recent_context:[{role:"user",content:"My old address is in Spruce Cove."}]}]) {
        const p=await ask(query,opts);
        expect(p.retrieval,query).toMatchObject({history_withheld:true,index:"none",embedding_cache:"not_requested",
          semantic_status:"not_requested",candidates_examined:0,context_messages_used:0});
        expect(p.freshness).toMatchObject({latest_accepted_at:null,latest_processed_at:null,pending_count:0});
        expect(p.context).toBe("");
        expect(p.memories).toEqual([]);
        expect(p.companion?.response).toMatchObject({posture:"respect_boundary",current_request:"draft",included:true});
        expect(atlasTurnWithoutHistory(p.companion,p.agent_context!,false)).toBe(true);
        expect(p.agent_context).toBe(empty.agent_context!);
        expect(guide(p)).toBe(guide(empty));
        expect(guide(p)).toMatch(/intended reader.*Draft only.*Send nothing/);
        expect(guide(p)+p.agent_context).not.toMatch(/Spruce|Silver|PRIVATE_EXAMPLE|move|teacher|\bage\b/);
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
        expect(atlasActionNotice(p as AtlasPacket)).toBe("");
      }
    }
    for (const extra of [{token_budget:0},{token_budget:empty.tokens_used-1},{companion:false,companion_details:false}]) {
      const p=await ask(note,extra);
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.companion?.response.current_request).toBeUndefined();
      expect(guide(p)).toBe("");
    }
    expect(guide(await ask(note,{token_budget:empty.tokens_used}))).toBe(guide(empty));
    // A style adjective alone is no reason to steer the answering model.
    for (const query of ["Can you write a short message to the class about Friday?",
        "I'm furious. Write a short reply to the committee.", "I got the job! Draft a brief announcement for our team."]) {
      const p=await ask(query);
      expect(p.retrieval.history_withheld,query).toBe(true);
      expect(p.companion?.response.posture).toBe("task");
      expect(p.agent_context).toBe("");
      expect(guide(p)).toBe("");
    }
    expect(embeddings).toBe(0);
    expect((await ask("Where do I live?",{embedding_wait_ms:0})).context).toContain("Spruce Cove");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(3);
  } finally {f.store.close();}
});

test("a quotation, prior work, host style, second task or withdrawal cannot select a new draft",async()=>{
  const f=companionFixture();
  try {
    for (const query of ["Keep the move private.","Give me a brief update on my order.",
        "Write a one-line database query for the message table.","Write a short email parser.",
        "Translate ‘Draft a brief note’ into French.","I asked him to write a short note.",
        "I’m rehearsing a scene. Write a short note to our director.",
        "Use what you remember to write a brief reply.","Draft a reply to my sister.",
        "I wrote a caption without mentioning the venue.","Do I have to reply to you?",
        note+" Never mind.",note+" Leave me alone.",note+" Goodbye.",note+" Just listen.",
        "Write a short note to Lia and send it now.","I'm falling asleep at the wheel. Draft a brief text to Mia.",
        "Help me tell my brother I might hurt myself in one sentence."]) {
      const p=await f.recall(query,at(2),owner);
      expect(p.companion?.response.current_request,query).not.toBe("draft");
      expect(guide(p)).not.toContain("Draft only");
    }
    expect((await f.state("I'm in danger. "+note,at(2),owner)).response.posture).toBe("safety");
    for (const reply_style of ["task","safety","let_go","listen","respect_boundary"]) {
      const p=await f.recall(note,at(2),{...owner,reply_style});
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.companion?.response.current_request).toBeUndefined();
    }
  } finally {f.store.close();}
});

test("the host still owns recording, withdrawal, audience and authorization",async()=>{
  const f=companionFixture(), app=new App(f.store), previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory=f.memory;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const chat=await openAtlasConversation({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      fetch:r=>app.fetch(r),agent_id:"wren",thread_id:"home",verified_owner:true,companion:true,
      audience:"private",capture:true});
    const ask=(message_id:string,content=note,prior?:string)=>chat.beforeTurn({role:"user",message_id,content},
      prior ? {recent_context:[{role:"user",content:prior}]} : {});
    const first=await ask("first");
    expect(first.packet.retrieval.history_withheld).toBe(true);
    expect(first.packet.retrieval.capture_paused).toBeUndefined();
    expect(chat.capturePaused).toBe(false);
    expect(first.packet.companion?.response.current_request).toBe("draft");
    chat.setAudience("shared");
    expect(first.signal.aborted).toBe(true);
    expect(await (await ask("shared")).afterTurn()).toBeUndefined();
    chat.setAudience("private");
    const exercise=await ask("exercise",note,"Translate my next sentence.");
    expect(exercise.packet.companion?.response.current_request).toBeUndefined();
    const veto=await ask("pause",note,"Stop recording this conversation.");
    expect(veto.packet.retrieval.capture_paused).toBe(true);
    expect(veto.packet.companion?.response.current_request).toBeUndefined();
    expect(chat.capturePaused).toBe(true);
    expect(await veto.afterTurn()).toBeUndefined();
    const deletion=await ask("erase","Forget me. "+note);
    expect(deletion.packet.companion?.response.lookup_only).toBe("erase");
    expect(deletion.packet.companion?.response.current_request).toBeUndefined();
    expect(await deletion.afterTurn()).toBeUndefined();
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(ask("denied")).rejects.toMatchObject({code:"tool"});
    chat.close();
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});
