import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const fact=(predicate:string,object:string)=>({kind:"assertion" as const,scope:"user:alex",subject:"Alex",predicate,object});

test("direct questions about the listener do not look up the speaker's life by word overlap",async()=>{
  const f=companionFixture();
  try {
    const ask=(query:string,options={})=>f.recall(query,at(4),{...owner,...options});
    f.seed("book",at(1),"My favorite book is Love Letters from Oslo.",fact("favorite_book","Love Letters from Oslo"));
    f.seed("work",at(1),"I feel angry about my late shift.",fact("feels","angry about a late shift"));
    f.seed("wrist",at(1),"I hurt my wrist at fencing.",fact("injury","hurt wrist at fencing"));
    f.seed("help",at(1),"I provide respite care for Tia.",fact("role","respite care for Tia"));
    f.seed("diary",at(1),"I keep a journal about empathy.",fact("keeps","a journal about empathy"));
    f.seed("art",at(1),"I study art with friends.",fact("studies","art with friends"));
    f.seed("trust",at(1),"I trust Sol with bookkeeping.",fact("trusts","Sol with bookkeeping"));
    f.seed("move",at(2),"I feel angry about the move.");
    const moment=f.seed("moment",at(4),"I feel lonely in the new apartment.");
    expect(companionEpisodeAllowed(moment.decision,moment.e)).toBe(true);
    const baseline=await ask("Hello");
    for(const q of ["Do you love me, Wren?", "Do you care about me?", "Do I matter to you?",
      "Wren, are you angry with me?", "Do you ever feel angry with me?", "Do you feel anger?", "Are you still angry about what I said?",
      "Did I hurt your feelings?", "Are you hurt?", "Can you feel empathy?", "Do you feel empathy for me?",
      "Can you get angry?", "Can you feel joy?", "How do you feel about us?", "Do you care for me?", "Are we friends?", "What do I mean to you?", "Are we okay?", "Do you trust me?"]){
      for (const options of [{},{session_start:true,companion_details:false,recent_context:[{role:"assistant",content:"What about Oslo?"}]},
        {reply_style:"task",response_format:"native-v1"}]) {
        const p=await ask(q,options);
        expect(p.memories,q).toEqual([]);
        expect(p.context,q).toBe("");
        expect(p.companion?.recollections,q).toBeUndefined();
        expect(p.retrieval,q).toMatchObject({semantic_status:"not_requested",context_messages_used:0,candidates_examined:0});
        expect(p.companion?.emotions,q).toEqual(baseline.companion!.emotions);
        expect(p.agent_context,q).not.toMatch(/Oslo|shift|fencing|Tia|journal|apartment|bookkeeping/);
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      }
    }
    expect((await ask("Wren, are you angry with me?")).companion?.response.concern).toBe("resentment");
    expect((await ask("Do you love me, Wren?")).companion?.response.concern).toBe("affection");
    expect((await ask("Do you feel anger?")).companion?.response.concern).toBe("anger");
    const empathy=await ask("Do you feel empathy for me?");
    expect(empathy.companion?.reflection).toMatchObject({focus:"check_in",feelings:[{name:"empathy"}]});
    expect(atlasTurnInstructions(empathy as AtlasPacket)).toContain("present simulation");
    const ability=await ask("Can you feel empathy?");
    expect(ability.agent_context).toContain("simulate");
    expect(ability.companion?.reflection).not.toHaveProperty("feelings");
    expect((await ask("What is my favorite book?")).context).toContain("Oslo");
    expect((await ask("Do you trust me to handle the bookkeeping?")).context).toContain("Sol");
    expect((await ask("What did I tell you about my journal?")).context).toContain("empathy");
    expect((await ask("Do you love me? What is my favorite book?")).memories.map(m=>m.object)).toEqual(["Love Letters from Oslo"]);
    f.remove("moment");
    expect((await ask("Do you feel empathy for me?")).agent_context).not.toBe(empathy.agent_context);
    expect((await ask("Can you feel empathy?")).agent_context).toBe(ability.agent_context);
  }finally{f.store.close();}
});

test("the assistant's values come from its own statements, without importing a user's similar assertion",async()=>{
  const f=companionFixture();
  try {
    const read=(q:string,opts={})=>f.recall(q,at(5),{...owner,...opts});
    f.seed("speaker",at(1),"I value privacy in letters.",fact("values","privacy in letters"));
    const object="it gives people room to decide";
    const claim={subject:"honesty",predicate:"agent_values",object};
    const words="I value honesty because "+object+".";
    f.seed("wrong-speaker",at(2),words,claim);
    expect((await read("What do you value?")).companion?.principles).toEqual([]);
    const view=f.seed("view",at(3),words,claim,assistant);
    expect(companionEpisodeAllowed(view.decision,view.e)).toBe(true);
    for(const q of ["What do you value?", "Wren, what are your values?", "What are your core values?",
      "What principles guide you?", "What matters most to you?", "Tell me about your values."]){
      const p=await read(q);
      expect(p.context,q).toBe("");
      expect(p.companion?.principles.map(v=>v.source.event_id),q).toEqual(["view"]);
      expect(p.agent_context,q).toContain(object);
      expect(p.agent_context,q).not.toContain("privacy in letters");
      expect(p.retrieval.semantic_status,q).toBe("not_requested");
    }
    for (const q of ["Mira, what are your values?", "What do you value, Mira?"]) {
      const other=await read(q);
      expect(other.agent_context,q).toBe("");
      expect(other.companion?.grounding.sources,q).toEqual([]);
      expect(other.companion?.principles,q).toEqual([]);
    }
    const withheld=await read("What are your values?",{withhold_history:true});
    expect(withheld.companion?.principles).toEqual([]);
    expect(withheld.agent_context).not.toContain(object);
    expect((await read("What are my values?")).context).toContain("privacy in letters");
    expect((await read("Do you love me?")).agent_context).not.toContain(object);
    f.remove("view");
    const gone=await read("What are your values?");
    expect(gone.companion?.principles).toEqual([]);
    expect(gone.memories).toEqual([]);
  }finally{f.store.close();}
});
