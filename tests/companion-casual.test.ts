import {expect,test} from "bun:test";
import {atlasActionNotice,atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {immediateExchange} from "../src/companion-cues.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const recent_context=[{role:"user",content:"I’m grieving. The locket reminds me of Fern’s funeral."},
  {role:"assistant",content:"Would you like company or suggestions?"}];
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

test("an invitation to chat or laugh after a loss needs no search, old mood or standing preference",async()=>{
  const f=companionFixture();
  try {
    const fact={scope:"user:alex",kind:"assertion" as const,subject:"Alex"};
    f.seed("club",at(1),"I'm a member of the Just Chat club.",{...fact,predicate:"member_of",object:"the Just Chat club"});
    f.seed("book",at(2),"My favorite book is Tell Me Something Silly.",
      {...fact,predicate:"favorite_book",object:"Tell Me Something Silly"});
    f.seed("joke",at(3),"I told a joke at my cousin's wedding.",
      {...fact,subject:"Joke",predicate:"told_at",object:"my cousin's wedding"});
    for (const [i,words] of ["I trust you.","I love you.","I’m grateful.","I’m worried.","I’m grieving.",
        "You broke my trust.","I’m sad about Fern’s funeral."].entries())
      f.seed("visit-"+i,at(10+10*i),words,{}, {thread_id:"visit-"+i});
    f.seed("support",at(71),"As a rule, please ask before giving advice.",{predicate:"support_preference"});
    const before=await f.state("Hello",at(72),owner);
    expect(before.relationship.repair).toBe("unresolved");
    expect((await f.state("I’m grieving.",at(72),owner)).response.preference?.style).toBe("ask_first");
    const read=(query:string,extra={})=>f.recall(query,at(72),{...owner,recent_context,embedding_wait_ms:200,...extra});
    for (const [target,queries] of Object.entries({
      connect:["Can we just chat?","Hey Wren, could we talk for a few minutes?","I’d like to chat.",
        "Can we have a quick chat?","Hi! Let’s hang out."],
      listen:["Keep me company.","Could you just keep me company for a bit?","I could use some quiet company."],
      task:["Tell me something silly.","Wren, please tell me something funny.","Can you make me laugh?",
        "Tell me a joke about ducks.","Can you tell me a funny story?","Make up a silly story.",
        "Hi! Tell me a joke.","I’d like to hear a joke."],
    })) for (const query of queries) {
      const p=await read(query);
      expect(p.companion?.response.posture,query).toBe(target);
      expect(p.companion?.turn.cues).toEqual([]);
      expect(p.companion?.response.preference).toBeUndefined();
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.memories).toEqual([]);
      expect(p.context).toBe("");
      expect(p.freshness.latest_accepted_at).toBeNull();
      expect(p.retrieval).toMatchObject({history_withheld:true,context_messages_used:0,
        candidates_examined:0,index:"none",semantic_status:"not_requested"});
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      if (target==="task") expect(p.agent_context!+guide(p)).toBe("");
      else expect(guide(p)).toContain(target==="listen"?"No advice":"invitation to chat");
    }
    expect((await read("What do you remember about Just Chat?",{embedding_wait_ms:0})).context).toContain("the Just Chat club");
    expect((await read("What is my favorite book?",{embedding_wait_ms:0})).context).toContain("Tell Me Something Silly");
    expect((await read("What joke did I tell at the wedding?",{embedding_wait_ms:0})).context).toContain("my cousin's wedding");
    expect(await f.state("Hello",at(72),owner)).toEqual(before);
  } finally {f.store.close();}
});

test("a change of subject leaves the old topic alone without a storage disclaimer",async()=>{
  const f=companionFixture();
  try {
    for (const query of ["Can we change the subject?","A different topic please.","Let’s switch topics.",
        "Can we talk about something lighter?","I’m sad. Let’s move on.","Change the subject. Tell me a joke."]) {
      const p=await f.recall(query,at(6),{...owner,recent_context});
      expect(p.companion?.response.posture,query).toBe("respect_boundary");
      expect(p.agent_context!+guide(p)).not.toMatch(/delet|eras|stor|lookup|funeral/i);
      expect(guide(p)).toContain("change the subject");
      expect(atlasActionNotice(p as AtlasPacket)).toBe("");
      expect(p.memories).toEqual([]);
    }
    const read=(q:string)=>f.recall(q,at(6),owner);
    expect(guide(await read("Can we chat? Delete my history."))).toContain("didn’t delete");
    expect(guide(await read("Stop recording. Let’s change the subject."))).toContain("memory settings");
    for(const [query,posture] of [["Tell me something kind.","comfort"],["Please comfort me.","comfort"],
      ["I’m in danger. Tell me a joke.","safety"],["Goodbye. Can we chat?","let_go"],
      ["Please don’t tell me a joke.","respect_boundary"],["Write a funny line for a dinner invitation.","task"]])
      expect((await read(query)).companion?.response.posture,query).toBe(posture);
  } finally {f.store.close();}
});

test("protected reads keep the current request local at small budgets while preserving startup and named questions",async()=>{
  const f=companionFixture();
  try {
    const query="Can we just chat?";
    f.seed("club",at(1),"Just Chat meets at the lighthouse.",{kind:"assertion",subject:"Just Chat",predicate:"meets_at",object:"the lighthouse"});
    const read=(extra={})=>f.recall(query,at(3),{...owner,...extra});
    const full=await read();
    for (const token_budget of [0,1,full.tokens_used-1,full.tokens_used]) {
      const p=await read({token_budget});
      expect(!!guide(p)).toBe(token_budget>=full.tokens_used);
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(p.context).toBe("");
    }
    for(const extra of [{companion:false,companion_details:false},{companion_details:false},{reply_style:"task"},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},{withhold_history:true}])
      expect((await read(extra)).retrieval.history_withheld).toBe(true);
    expect((await read({reply_style:"safety"})).companion?.response.posture).toBe("safety");
    expect((await read({session_start:true})).retrieval.history_withheld).toBeUndefined();
    expect((await read({unverified_speaker:undefined,companion:false,companion_details:false})).context).toContain("lighthouse");
    for(const q of ["Just Chat","Tell me about Just Chat.","What is my favorite joke?","Tell me the joke I told you.",
      "Can we chat about my private club?","Tell me something funny I said.","Tell me a joke about my sister.",
      "Is “let’s chat” too informal?","Can we change the subject line?","Keep me company, Robin.",
      "I need company records.","She asked, “Can we just chat?”","Can we chat? Where is my locket?"])
      expect(immediateExchange(q,"wren"),q).toBeUndefined();
  } finally {f.store.close();}
});
