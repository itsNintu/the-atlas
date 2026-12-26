import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {feelingQuestion} from "../src/companion-feelings.ts";
import {memoryTokens} from "../src/memory.ts";

const owner={companion_details:true,unverified_speaker:false,token_budget:180};
const fact=(predicate:string,object:string)=>({kind:"assertion" as const,subject:"Alex",scope:"user:alex",predicate,object});

test("leading questions about the listener use the same simulation and never search for a matching user fact",async()=>{
  const f=companionFixture();
  try {
    f.seed("show",at(1),"My favorite show is Happy Valley.",fact("favorite_show","Happy Valley"));
    f.seed("complaint",at(2),"I'm angry about the missing heirloom.",fact("angry_about","the missing heirloom"));
    f.seed("play",at(3),"My first play is Sad Sunday.",fact("first_play","Sad Sunday"));
    f.seed("book",at(4),"My favorite book is Love Boat.",fact("favorite_book","Love Boat"));
    for (const day of [12,39,68,95,124,157]) {
      const {decision,e}=f.seed("visit-"+day,at(day),"I appreciate your help. I trust you.",{},{thread_id:"week-"+day});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    }
    const ask=(q:string,extra={})=>f.recall(q,at(169),{...owner,...extra});
    const cold=await ask("Are you sad?");
    const loss=f.seed("loss",at(169),"I'm grieving for my brother.");
    expect(companionEpisodeAllowed(loss.decision,loss.e)).toBe(true);
    for (const [plain,...leading] of [
      ["Are you happy?","Aren’t you happy?","Are you not happy?","Are you happy or not?","You’re happy, aren’t you?"],
      ["Are you sad?","Why are you sad?","You're not sad, are you?","Don't you feel sad?","What's making you sad?"],
      ["Are you worried about me?","Wren, aren't you worried about me?"],
      ["Are you proud of me?","Are you even proud of me?"],
      ["Do you feel empathy for me?","Do you not feel empathy for me?"],
      ["Are you angry?","Aren't you angry?"],
      ["Are you angry with me?","You’re not angry with me, are you?","Aren’t you angry with me?",
        "Aren't you feeling angry with me?", "You aren't angry with me, are you?"],
      ["Do you trust me?","Don't you trust me?"],
      ["Do you love me?","Do you not love me?","You don’t love me, do you?"],
      ["Do you care about me?","Don’t you care about me anymore?"],
      ["Can you feel joy?","Can't you feel joy?"],
      ["What's your mood?","What’s your mood like?", "How is your mood?"],
    ]) {
      const reference=await ask(plain);
      expect(reference.agent_context,plain).toBeTruthy();
      for(const q of leading) {
        const p=await ask(q,{session_start:true,recent_context:[{role:"assistant",content:"Tell me about your favorite show."}]});
        expect(p.agent_context,q).toBe(reference.agent_context);
        expect(p.companion?.turn.cues,q).toEqual([]);
        expect(p.companion?.emotions,q).toEqual(reference.companion!.emotions);
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
        expect(p.memories,q).toEqual([]);
        expect(p.retrieval,q).toMatchObject({semantic_status:"not_requested",context_messages_used:0,candidates_examined:0});
        expect(p.agent_context).not.toMatch(/Valley|heirloom|Sunday|Boat|brother/);
      }
    }
    const q="Why are you sad?";
    const current=await ask(q);
    expect(current.agent_context).toContain("sadness stands out");
    expect(current.agent_context).toContain("Leave the cause open");
    expect((await ask("Are you not happy?")).agent_context).toContain("joy is quiet");
    expect((await ask(q,{token_budget:current.tokens_used-1})).agent_context).toBe("");
    expect((await ask(q,{withhold_history:true})).agent_context).toBe("");
    for (const flags of [{conversation_scope:"thread",thread_id:"another"},
        {valid_at:at(189)}]) expect((await ask(q,flags)).agent_context).toBe(cold.agent_context);
    f.remove("loss");
    expect((await ask(q)).agent_context).toBe(cold.agent_context);
    expect((await ask("Aren't you happy? What is my favorite book?")).memories.map(m=>m.object)).toEqual(["Love Boat"]);
    expect((await ask("What is my favorite show?")).context).toContain("Happy Valley");
    expect((await ask("What is my favorite book?")).context).toContain("Love Boat");
    for (const other of ["Mira, don't you love me?", "Isn't Mira happy?", "Doesn't Nora love me?",
      "Don't you trust me to handle the paperwork?", "Aren’t you angry? Put this into French."]) {
      const p=await ask(other);
      expect(p.companion?.response.posture,other).toBe("task");
      expect(p.companion?.reflection,other).toBeNull();
      expect(p.companion?.response.concern,other).toBeUndefined();
    }
  } finally {f.store.close();}
});

test("the listener's present response cannot be inferred for someone else, a task or a specific subject",()=>{
  for (const q of ["Aren't you happy with the draft?", "Don’t you feel happy about my promotion?",
    "Aren't you happy to read it?", "Aren’t you excited for tomorrow?", "What’s making you sad in this dialogue?",
    "Aren't you happy, Maya?", "Mira, aren't you sad?", "Why were you sad?", "She asked, aren't you happy?",
    "You are not happy.", "Don't be sad.", "I'm not happy.", "‘Aren’t you happy?’", "Aren't you happy? Translate that.",
    "I am grieving. Are you not happy?", "Please just listen. Don't you feel joy?"])
    expect(feelingQuestion(q,"wren"),q).toBeUndefined();
});

test("a contracted question beside a name still belongs to the named listener",async()=>{
  const f=companionFixture();
  try {
    f.seed("event",at(2),"I was treated unfairly.");
    const ask=(q:string)=>f.recall(q,at(2),owner);
    const plain=await ask("Are you angry?");
    expect(plain.agent_context).toContain("noticeable simulated response");
    for (const q of ["Wren, aren’t you angry?", "Aren't you angry, Wren?"]) {
      const p=await ask(q);
      expect(p.agent_context,q).toBe(plain.agent_context);
      expect(p.companion?.response.concern).toBe("anger");
      expect(p.companion?.grounding.sources.map(s=>s.event_id)).toEqual(["event"]);
    }
    for (const q of ["Luca, aren’t you angry?", "Aren't you angry, Luca?"]) {
      const p=await ask(q);
      expect(p.agent_context,q).toBe("");
      expect(p.companion?.response.concern).toBeUndefined();
      expect(p.companion?.grounding.sources).toEqual([]);
    }
  } finally {f.store.close();}
});
