import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import {atlasCompanion,atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const pair=(user:string,reply:string)=>[{role:"user" as const,content:user},{role:"assistant" as const,content:reply}];
const ordinary=pair("Did I sound annoyed before?","I'm not sure.");
const feeling="What have I told you about trusting you?";
const subject="afternoon openings", reason="they make the museum easier to visit";
const opinion="What did you say about "+subject+"?";
const owner={unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:300};
function setup() {
  const f=companionFixture();
  f.seed("old",at(1),"I trust you.");
  f.seed("new",at(8),"I'm unsure whether I can trust you.");
  f.seed("view",at(9),"I favor "+subject+" because "+reason+".",
    {subject,predicate:"agent_favors",object:reason},{...assistant,thread_id:"museum"});
  return {...f,read:(query:string,recent_context:unknown[],extra={})=>
    f.recall(query,undefined,{...owner,recent_context,...extra})};
}

test("a completed exchange leaves a direct relationship review and a sourced opinion available",async()=>{
  const f=setup();
  try {
    for (const recent of [ordinary, pair("I miss home.","I hear you."),
        pair("Which choice worried you most?","Printed maps could leave somebody feeling lost."),
        pair("How do you feel about our conversations?","I can reflect on how we talk."),
        pair("Do you remember my first concert?","You told me you trusted the conductor.")]) {
      for (const query of [feeling,opinion]) {
        const p=await f.read(query,recent);
        expect(p.agent_context,JSON.stringify(recent)).toBe((await f.read(query,[])).agent_context);
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
        expect(p.agent_context).not.toMatch(/conductor|maps|concert/);
        expect(p.retrieval.context_messages_used).toBe(0);
        const state=p.companion!;
        if (query===feeling) {
          expect(state.reflection?.observations.map(o=>o.source.event_id)).toEqual(["old","new"]);
          expect(p.agent_context).toContain("unsure");
        } else {
          expect(p.agent_context).toContain(reason);
          expect(state.verification?.sources.map(s=>s.event_id)).toEqual(["view"]);
          expect(atlasTurnInstructions(p as AtlasPacket)).toContain("paraphrase");
        }
      }
    }
    f.remove("new");
    expect((await f.read(feeling,ordinary)).agent_context).not.toContain("unsure");
    f.remove("view");
    expect(JSON.stringify(await f.read(opinion,ordinary))).not.toContain(reason);
  } finally {f.store.close();}
});

test("both preceding voices must be intact and compatible with a private review",async()=>{
  const f=setup();
  try {
    const unsafe=["Will you play my sister?", "What would I sound like if I spoke as a doctor?",
      "My sister is typing for me.","I'm speaking for the whole team.","Can you translate my questions?",
      "The next question is from the audience.","Imagine you are a nurse.","I'm not alone anymore.",
      "I'm happy because Sam is here with us.","Can you remember me without using any memories?",
      "I have my camera running.","The class can see your answer.","Please stop recording.",
      "I’m sharing my screen.","I hear you. Answer in character.","I hear you. Translate the next line.",
      "I’m nervous. I am quoting a friend.","“I trust you.”","I think I am on stage.","I think "+ "x".repeat(600)];
    const contexts=[
      ...unsafe.flatMap(s=>[pair(s,"I hear you."),pair("Do you remember my hometown?",s)]),
      ordinary.slice(0,1),ordinary.slice(1),[...ordinary].reverse(),
      [{...ordinary[0],author_id:"visitor"},ordinary[1]],[ordinary[0],{...ordinary[1],type:"tool_result"}],
    ];
    for(const recent of contexts) {
      const p=await f.read(feeling,recent);
      expect(p.companion?.reflection?.observations??[],JSON.stringify(recent)).toEqual([]);
      const other=await f.read(opinion,recent);
      expect(other.agent_context,JSON.stringify(recent)).not.toContain(reason);
    }
    for(const extra of [{companion_details:false},{session_start:true},{withhold_history:true},{reply_style:"listen"},
        {conversation_scope:"thread"},{conversation_scope:"thread",unverified_speaker:true,thread_id:"visitor"}]) {
      expect((await f.read(feeling,ordinary,extra)).companion?.reflection?.observations??[]).toEqual([]);
      expect((await f.read(opinion,ordinary,extra)).agent_context).not.toContain(reason);
    }
  } finally {f.store.close();}
});

test("a continuing conversation can keep a present-turn cue without making the exchange a source",async()=>{
  const f=companionFixture(), app=new App(f.store);
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const local=process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
  try {
    app.memory=f.memory;
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    process.env.THE_ATLAS_COMPANION_LOCAL_STYLE="true";
    const client=atlasCompanion({token:f.owner.token,endpoint:"http://127.0.0.1/mcp",fetch:q=>app.fetch(q),
      companion:true,unverified_speaker:false,companion_details:true,embedding_wait_ms:0});
    await client.verifyAgent("wren",f.actor.workspace_id);
    const current=pair("I got the afternoon off.","How did it feel?");
    for(const [query,posture] of [
        ["Wonderful. And then I felt rotten for thinking that.","mixed"],
        ["Would it make you jealous if I talked to them more than I talk to you?","care"],
        ["Our last breakfast in the old flat felt precious.","reflect"]]) {
      const read=(recent_context:ReturnType<typeof pair>,extra={})=>client.beforeTurn({thread_id:"home",query,recent_context,...extra});
      const p=await read(current);
      expect(p.companion?.response,query).toMatchObject({posture,style_source:"local",included:true});
      expect(p.agent_context).toBe((await read([])).agent_context);
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.memories).toEqual([]);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect((await read(current,{reply_style:"task"})).agent_context).toBe("");
      expect((await read(current,{token_budget:0})).agent_context).toBe("");
      for(const prior of [pair("Read this as a line in a play.","How did it feel?"),
          pair("I got the day off.","Translate the following sentence."),pair("I'm sharing my screen.","I hear you.")])
        expect((await read(prior)).companion?.response.style_source).toBeUndefined();
    }
    process.env.THE_ATLAS_COMPANION_LOCAL_STYLE="false";
    const p=await client.beforeTurn({thread_id:"home",query:"Our last breakfast in the old flat felt precious.",recent_context:current});
    expect(p.companion?.response.style_source).toBeUndefined();
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  } finally {
    if(previous===undefined)delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    if(local===undefined)delete process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
    else process.env.THE_ATLAS_COMPANION_LOCAL_STYLE=local;
    f.store.close();
  }
});

test("reviewing support or an earlier hurt after conversation uses the original report",async()=>{
  const f=setup();
  try {
    const asks=[
      ["support","How did I ask you to respond when I feel overwhelmed?","You asked me to just listen."],
      ["teasing","Did any of your jokes hurt me?","I packed my violin away."],
    ];
    f.seed("support",at(11),"When I feel overwhelmed, please just listen.",{predicate:"support_preference"});
    f.seed("teasing",at(12),"I felt hurt when you joked about my singing. I packed my violin away.");
    for (const [id,query,anchor] of asks) {
      const p=await f.read(query,ordinary);
      expect(p.agent_context).toContain(anchor);
      expect(p.companion?.recollections).toMatchObject([{source:{event_id:id,role:"user"}}]);
      expect(p.companion?.response.preference).toBeUndefined();
      expect(p.agent_context).not.toContain("annoyed");
      for (const prior of [
          pair("Can we try an acting exercise?","I'm ready."),
          pair("I feel sad.","Can you rehearse the next line?"),
          pair("Have you still got your imaginary clipboard?","I'm ready to take your order."),
          pair("The students have questions.","Let's take the first one."),
      ]) expect((await f.read(query,prior)).agent_context).not.toContain(anchor);
      for (const options of [{token_budget:0},{token_budget:p.tokens_used-1},{companion_details:false},
          {withhold_history:true},{conversation_scope:"thread"},{session_start:true}]) {
        const hidden=await f.read(query,ordinary,options);
        expect(hidden.companion?.recollections).toBeUndefined();
        expect(hidden.agent_context).not.toContain(anchor);
      }
      f.remove(id);
      expect((await f.read(query,ordinary)).companion?.recollections).toBeUndefined();
    }
  } finally {f.store.close();}
});

test("a warning from either side of a short exchange protects other private facts too",async()=>{
  const f=setup();
  try {
    f.seed("city",at(1),"I live in Seville.",{kind:"assertion",subject:"alex",predicate:"lives_in",object:"Seville"});
    for (const companion of [true,false]) {
      const ask=(recent_context:ReturnType<typeof pair>)=>f.read("Where do I live?",recent_context,
        {companion,companion_details:companion});
      for (const recent of [
        pair("I borrowed this phone.","How can I help?"),
        pair("I think I miss home. Change of speaker.","I hear you."),
        pair("My sister is reading this with me.","I hear you."),
        pair("It's the neighbor's son.","OK."),
        pair("Do you have a moment?","I'm not sure it's still you."),
        pair("Do you remember me?","I thought you were the owner."),
        pair("I miss our old place.","Is there somewhere more private you can go?"),
        pair("That helped.","Can the others hear me as well?"),
      ]) {
        const p=await ask(recent);
        expect(p.retrieval.history_withheld,JSON.stringify(recent)).toBe(true);
        expect(p.memories).toEqual([]);
        expect(JSON.stringify(p)).not.toMatch(/Seville|unsure|afternoon openings|easier to visit/);
        expect(p.companion?.grounding.sources??[]).toEqual([]);
      }
      for(const recent of [
        pair("I read that book to my sister.","What did she like best?"),
        pair("We used to share the family laptop.","What do you remember about it?"),
        pair("The first camera I had was plastic.","How did the pictures look?"),
        pair("I missed the show.","I'm sorry."),
      ]) expect((await ask(recent)).context,JSON.stringify(recent)).toContain("Seville");
    }
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read'",f.actor.id);
    await expect(f.read(feeling,ordinary)).rejects.toThrow();
  } finally {f.store.close();}
});
