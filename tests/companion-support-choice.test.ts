import {expect,test} from "bun:test";
import {atlasCompanion,atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const user=(content:string)=>({role:"user" as const,content});
const reply=(content:string)=>({role:"assistant" as const,content});
const ask="Would you like company or suggestions?";
const answer=[user("I’m sad."),reply(ask)];
const quiet=[user("Just listen."),reply("I'm listening.")];
const owner={unverified_speaker:false,companion_details:true};
const guide=(packet:unknown)=>atlasTurnInstructions(packet as AtlasPacket);

function support(f:ReturnType<typeof companionFixture>,text:string) {
  const {e,decision}=f.seed("preference",at(1),text,{predicate:"support_preference"});
  expect(companionEpisodeAllowed(decision,e)).toBe(true);
}

test("the host's suggested listening and advice question works with a reply by name or position",async()=>{
  const f=companionFixture();
  try {
    support(f,"When I'm nervous, please ask me before you offer advice.");
    const message="I'm feeling nervous about visiting the new office.";
    const p=await f.recall(message,at(4),owner);
    expect(p.companion?.response.preference?.style).toBe("ask_first");
    const offer=guide(p).match(/“([^”]+)”/)?.[1];
    expect(offer).toBe("Would you like me to listen or offer advice?");
    for (const [query,answer] of [["Listen.","company"],["The first one.","company"],
        ["Advice, please.","suggestions"],["The second one.","suggestions"]] as const) {
      const turn=await f.recall(query,at(4),{...owner,recent_context:[user(message),reply(offer!)]});
      expect(turn.companion?.response.support_choice,query).toBe(answer);
      expect(turn.companion?.response.preference).toBeUndefined();
      expect(turn.retrieval.history_withheld).toBeTrue();
      expect(guide(turn)).toContain(answer==="company"?"No advice or questions":"one small, optional step");
    }
  } finally {f.store.close();}
});

test("an answer to a support offer takes precedence over asking again or searching for unrelated ideas",async()=>{
  const f=companionFixture();
  try {
    support(f,"As a rule, please ask before giving advice.");
    f.seed("ideas",at(2),"My ideas include beekeeping.",{scope:"user:alex",kind:"assertion",subject:"Alex",predicate:"ideas",object:"beekeeping"});
    f.seed("trust",at(3),"I trust you.");
    const initial=await f.state("I’m sad.",at(4),owner);
    expect(initial.response).toMatchObject({posture:"ask_first",preference:{source:{event_id:"preference"}}});
    expect((await f.recall("Ideas.",at(4),owner)).agent_context).toContain("beekeeping");
    const off=await f.recall("Ideas.",at(4),{unverified_speaker:false,companion:false,recent_context:answer});
    expect(off.context).toBe("");
    expect(off.companion).toBeUndefined();
    expect(off.retrieval.history_withheld).toBe(true);
    expect((await f.recall("Ideas.",at(4),{unverified_speaker:false,companion:false})).context).toContain("beekeeping");
    for (const [query,choice] of [
      ["Company.","company"],["I’m sad. Company please.","company"],["I just want company.","company"],
      ["Just company, please.","company"],["The first one.","company"],
      ["Just company, thanks!","company"],["The first one, thank you.","company"],["The first. Thanks.","company"],
      ["Suggestions. I’m sad.","suggestions"],["Ideas, please.","suggestions"],
      ["I'd like one practical suggestion.","suggestions"],["The second one.","suggestions"],
      ["The second one, thanks.","suggestions"],["Thank you, the second one.","suggestions"],
    ]) {
      const p=await f.recall(query,at(4),{...owner,recent_context:answer,embedding_wait_ms:200});
      const listen=choice==="company";
      expect(p.companion?.response,query).toMatchObject({included:true,support_choice:choice,posture:listen?"listen":"advise"});
      expect(p.companion?.response.preference).toBeUndefined();
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.companion?.relationship.days_with_evidence).toBe(0);
      expect(p.context).toBe("");
      expect(p.freshness).toMatchObject({latest_accepted_at:null,latest_processed_at:null,pending_count:0,capture_only_count:0});
      expect(p.memories).toEqual([]);
      expect(p.retrieval).toMatchObject({index:"none",path:"history_withheld",history_withheld:true,context_messages_used:2,
        candidates_examined:0,semantic_status:"not_requested"});
      expect(p.agent_context).not.toMatch(/beekeeping|I trust you|Standing preference/);
      expect(guide(p)).toContain(listen?"No advice or questions":"one small, optional step");
      expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
      if (query==="Ideas, please.") expect(p.companion?.turn.cues).toEqual([]);
    }
    expect(await f.state("I’m sad.",at(4),owner)).toEqual(initial);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(3);
    expect(f.store.one("SELECT COUNT(*) n FROM memories").n).toBe(3);
  } finally {f.store.close();}
});

test("a request to listen lasts across the acknowledgment and yields to an explicit request or a new turn",async()=>{
  const f=companionFixture();
  try {
    support(f,"When I’m panicking, one simple step at a time helps me.");
    const panic="I feel panicky today.";
    const read=(query:string,recent_context:unknown[])=>f.state(query,at(7),{...owner,recent_context});
    expect((await read(panic,[])).response.preference?.style).toBe("advise");
    for (const previous of ["Just listen.","I need someone to listen.","I'm having a rough day. Just listen for a minute.",
        "Please listen while I get this out. No advice for now."]) {
      const c=await read(panic,[user(previous),reply("I’m listening.")]);
      expect(c.response,previous).toMatchObject({support_choice:"continue_listening",posture:"listen"});
      expect(c.response.preference).toBeUndefined();
    }
    for (const q of ["What should I do?","How do I bake bread?","Please translate this.","Ideas for a project?"])
      expect((await read(q,quiet)).response.support_choice,q).toBeUndefined();
    expect((await read("What should I do?",quiet)).response.posture).toBe("advise");
    for (const recent of [[user(panic),reply("I’m here.")], [...quiet,user("New subject.")],
        [user("No advice on this slide."),reply("Okay.")],[user("Please listen to me, Robin."),reply("Okay.")],
        [user("No advice. That's a line for a play."),reply("I'm listening.")]]) {
      expect((await read(panic,recent)).response.support_choice).toBeUndefined();
    }
    expect((await read(panic,[user(panic),reply("I hear you.")])).response.preference?.style).toBe("advise");
  } finally {f.store.close();}
});

test("the exact offer, both speaker roles and the order of the alternatives matter",async()=>{
  const f=companionFixture();
  try {
    const read=(query:string,recent_context:unknown[],options={})=>f.recall(query,at(5),{...owner,recent_context,...options});
    const reversed=[user("I miss Dad."),reply("I’m here. Do you want advice or company?")];
    expect((await read("The second one.",reversed)).companion?.response.support_choice).toBe("company");
    expect((await read("Suggestions.",[user("I had a rough day."),reply(ask)])).companion?.response.posture).toBe("advise");
    expect((await read("First, please.",reversed)).companion?.response.support_choice).toBe("suggestions");
    expect((await read("The second one, thanks.",reversed)).companion?.response.support_choice).toBe("company");
    expect((await read("First, thank you.",reversed)).companion?.response.support_choice).toBe("suggestions");
    for (const recent of [[reply(ask)], [reply("I’m sad."),user(ask)], [user("I’m sad."),user(ask)],
        [user("I’m sad."),reply("Company or advice or tea?")], [user("I’m sad."),reply("Company name or ideas?")],
        [user("I’m sad."),reply("Would you like suggestions or ideas?")], [user("I’m sad."),reply("She asked “"+ask+"”")],
        [user("She said “I’m sad.”"),reply(ask)], [user("I’m sad. That was a quote."),reply(ask)],
        [user("Translate this."),reply(ask)], [user("I'm sharing my screen."),reply(ask)],
        [user("Let's brainstorm."),reply(ask)], [user("I’m sad."),reply("x".repeat(700)+ask)],
        [user("I’m sad."),{...reply(ask),type:"generated_notification"}],
        [{...user("I’m sad."),metadata:{type:"tool_result"}},reply(ask)],
        [user("I’m sad."),reply("[kanban-wake] "+ask)]]) {
      expect((await read("Ideas.",recent)).companion?.response.support_choice,JSON.stringify(recent)).toBeUndefined();
    }
    for (const q of ["Yes.","No.","Either.","Both.","Neither.","I don't know.","The first. The second.",
        "The second one? Thanks.","No thanks.","Neither, thank you.","The first or second, thanks.",
        "The first one, thanks to my sister.","“The second one, thanks.”","The first one. No thanks.",
        "Ideas?","…Ideas.","Not ideas.","Company policies.","Ideas for dinner.","Translate: Ideas.","She said “Ideas.”",
        "“Ideas.”","Ideas. That was a line.","I need to forget that.","What did I say about the company?"])
      expect((await read(q,answer)).companion?.response.support_choice,q).toBeUndefined();
    for (const [query,posture] of [["I'm not safe.","safety"],["I have a plan to end my life. Ideas.","safety"],
        ["Goodbye.","let_go"],["Delete my history.","respect_boundary"]])
      expect((await read(query,answer)).companion?.response.posture).toBe(posture);
    for (const overrides of [{session_start:true},{withhold_history:true},{reply_style:"task"},{reply_style:"safety"}])
      expect((await read("Ideas.",answer,overrides)).companion?.response.support_choice).toBeUndefined();
    expect((await read("Ideas.",answer,{companion:false,companion_details:false})).companion).toBeUndefined();
  } finally {f.store.close();}
});

test("guest MCP uses only the visible exchange, and partial guidance cannot cross a budget cutoff",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  try {
    f.seed("opinion",at(1),"I am sad about the missing stationery.");
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      companion:true,unverified_speaker:true,embedding_wait_ms:0,fetch:request=>app.fetch(request)});
    const read=(token_budget:number)=>client.beforeTurn({thread_id:"guest",query:"Ideas.",recent_context:answer,token_budget});
    const full=await read(200);
    expect(full.retrieval.conversation_scope).toBe("thread");
    expect(full.companion?.response.support_choice).toBe("suggestions");
    expect(full.agent_context).not.toContain("stationery");
    expect(full.memories).toEqual([]);
    for (const budget of [0,1,full.tokens_used-1,full.tokens_used,full.tokens_used+1]) {
      const p=await read(budget),fits=budget>=full.tokens_used;
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
      expect(p.tokens_used).toBeLessThanOrEqual(budget);
      expect(p.companion?.response.support_choice).toBe(fits?"suggestions":undefined);
      expect(guide(p)).toBe(fits?guide(full):"");
    }
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(1);
  } finally {f.store.close();}
});
