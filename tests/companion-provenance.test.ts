import { expect, test } from "bun:test";
import { at, assistant, companionFixture } from "./companion-fixture.ts";
import { memoryTokens } from "../src/memory.ts";

const topic="quiet weekends", hint="You once said you prefer quiet weekends.";
const challenge="I don't remember saying that. Can you show me your source?";
const claim={subject:"Alex",predicate:"prefers",object:topic,kind:"assertion" as const};
const recent=(content=hint,role="assistant")=>({recent_context:[{role,content}]});

test("a challenge uses the previous claim to look up actual evidence without treating it as testimony",async()=>{
  const f=companionFixture();
  try {
    const missing=await f.recall(challenge,at(12),recent());
    expect(missing.companion?.verification).toEqual({target:"user_statement",status:"unverified",sources:[]});
    expect(JSON.stringify(missing)).not.toContain(topic);
    f.seed("unsupported",at(1),hint,{...claim,subject:"A volunteer"},assistant);
    const source=f.seed("reported",at(2),"I prefer quiet weekends.",claim);
    f.seed("someone",at(1),"Parker prefers quiet weekends.",{...claim,subject:"Parker"});
    f.seed("noise",at(1),"I enjoy going sailing.",{...claim,object:"going sailing"});
    f.seed("feelings",at(3),"I love you.");
    for (const query of [challenge,"Where did you get that idea?", "What's the evidence for that?"]) {
      const p=await f.recall(query,at(12),recent());
      expect(p.companion?.verification,query).toMatchObject({target:"user_statement",status:"related_source",
        sources:[{memory_id:source.id,event_id:"reported",role:"user",occurred_at:at(2)}]});
      expect(p.memories.map(m=>m.id)).toEqual([source.id]);
      expect(p.retrieval.context_messages_used).toBe(1);
      expect(p.agent_context).toContain("2026-01-02");
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(JSON.stringify(p)).not.toMatch(/Parker|unsupported|sailing|feelings|I love you|You once said/);
    }
    const explicit=await f.recall("When did I say I prefer quiet weekends?",at(12),recent("You enjoy going sailing."));
    expect(explicit.memories.map(m=>m.id)).toEqual([source.id]);
    expect(explicit.retrieval.context_messages_used).toBe(0);
    const changed=f.seed("instead",at(8),"I was mistaken. I prefer busy weekends.",
      {...claim,object:"busy weekends",change:{type:"correction",target_ids:[source.id]}});
    const correction=await f.recall(challenge,at(12),recent());
    expect(correction.companion?.verification?.status).toBe("unverified");
    expect(correction.memories.map(m=>m.id)).not.toContain(changed.id);
    f.remove("instead");
    expect((await f.recall(challenge,at(12),recent())).memories.map(m=>m.id)).toEqual([source.id]);
    f.remove("reported");
    const withdrawn=await f.recall(challenge,at(12),recent());
    expect(withdrawn.companion?.verification?.status).toBe("unverified");
    expect(withdrawn.memories).toEqual([]);
  } finally { f.store.close(); }
});

test("a search hint never crosses a speaker, conversation, clock, or source framing boundary",async()=>{
  const f=companionFixture();
  try {
    f.seed("private",at(4),"I prefer quiet weekends.",claim);
    f.seed("book",at(3),"The city library is closed on quiet weekends.",{...claim,subject:"City library",predicate:"closed_on"});
    f.seed("other",at(7),"I feel sad.",{},{thread_id:"guest",author_id:"reader"});
    f.event("pending",hint,at(5),assistant);
    for (const options of [{},recent(hint,"user"),recent(hint,"tool"),recent("Assistant: "+hint),
      recent("Here is the script. "+hint),recent("She said, “"+hint+"”"),recent("x".repeat(602)+" "+hint),
      recent("Parker prefers quiet weekends."),{...recent(),thread_id:"guest"},{...recent(),recorded_at:at(1)}]) {
      const p=await f.recall(challenge,at(8),options);
      expect(p.memories,JSON.stringify(options)).toEqual([]);
      expect(p.companion?.verification?.status).toBe("unverified");
      expect(JSON.stringify(p)).not.toContain(topic);
    }
    const boundary=await f.recall("Where did that come from? Stop talking about it.",at(9),recent());
    expect(boundary.memories).toEqual([]);
    expect(boundary.companion?.verification).toBeUndefined();
    const short=await f.recall(challenge,at(9),{...recent(),token_budget:1});
    expect(short.agent_context).toBe("");
    expect(short.companion?.verification?.sources).toEqual([]);
  } finally { f.store.close(); }
});

test("a claim about the agent's own view shows the exact cited reasons and abstains after withdrawal",async()=>{
  const f=companionFixture();
  try {
    const q="Is there a source behind that opinion of yours?";
    const context=recent("My view is that printed menus are useful.");
    const before=await f.recall(q,at(9),context);
    expect(before.companion?.verification?.sources).toEqual([]);
    const reason="they work without a phone";
    const opinion=f.seed("agent-view",at(2),"I favor printed menus because "+reason+".",
      {subject:"printed menus",predicate:"agent_favors",object:reason},assistant);
    f.seed("user-view",at(1),"I prefer printed menus.",{...claim,object:"printed menus"});
    f.seed("principle",at(1),"I value honesty because candor builds trust.",
      {subject:"honesty",predicate:"agent_values",object:"candor builds trust"},assistant);
    const p=await f.recall(q,at(9),context);
    expect(p.memories).toEqual([]);
    expect(p.companion?.verification).toMatchObject({target:"agent_opinion",status:"related_source",
      sources:[{memory_id:opinion.id,role:"assistant",event_id:"agent-view",occurred_at:at(2)}]});
    expect(p.agent_context).toContain(reason);
    expect(p.agent_context).toContain("Assistant message dates | 2026-01-02");
    expect(p.companion?.principles).toEqual([]);
    expect(JSON.stringify(p)).not.toMatch(/user-view|"principle"|honesty|candor builds/);
    f.remove("agent-view");
    expect((await f.recall(q,at(9),context)).companion?.verification?.status).toBe("unverified");
  } finally { f.store.close(); }
});

test("a named opinion check uses that exact topic across sessions even when the previous answer was about something else",async()=>{
  const f=companionFixture();
  try {
    const view=(name:string,reason:string,day:number)=>f.seed("view-"+day,at(day),
      "I favor "+name+" because "+reason+".",{subject:name,predicate:"agent_favors",object:reason},assistant);
    const named=view("night trains","they save a night of lodging",1);
    view("trains","rail travel is spacious",2);
    view("express buses","they run frequently",3);
    const other="I favor express buses because they run frequently.";
    const options=(previous?:string)=>({thread_id:"next",session_start:true,...(previous ? recent(previous) : {})});
    const question="What is the source for your opinion on night trains?";
    for (const prior of [undefined,other,"Here is the script. "+other,"She said, “"+other+"”"]) {
      const p=await f.recall(question,at(7),options(prior));
      expect(p.companion?.verification).toMatchObject({target:"agent_opinion",status:"related_source",
        sources:[{memory_id:named.id,role:"assistant",event_id:"view-1",occurred_at:at(1)}]});
      expect(p.retrieval.context_messages_used).toBe(0);
      expect(p.agent_context).toContain("they save a night of lodging");
      expect(p.agent_context).toContain("2026-01-01");
      expect(JSON.stringify(p)).not.toMatch(/express buses|frequently|spacious/);
    }
    for (const query of ["What's the basis for your view about night trains?",
      "Is there evidence behind what you think of night trains?",
      "Do you have a source for that opinion of yours on “night trains”?"]) {
      const p=await f.recall(query,at(7),options(other));
      expect(p.companion?.verification?.sources.map(s=>s.memory_id),query).toEqual([named.id]);
      expect(p.retrieval.context_messages_used).toBe(0);
    }
    const next=await f.recall("Is there a source behind that opinion of yours?",at(7),options(other));
    expect(next.companion?.verification?.sources.map(s=>s.event_id)).toEqual(["view-3"]);
    expect(next.retrieval.context_messages_used).toBe(1);
    for (const prior of ["Here is the script. "+other,"She said, “"+other+"”"]) {
      const p=await f.recall("What is the source for that opinion?",at(7),options(prior));
      expect(p.companion?.verification?.status).toBe("unverified");
      expect(p.retrieval.context_messages_used).toBe(0);
    }
    for (const query of ["“"+question+"”","Here is the script. "+question]) {
      const p=await f.recall(query,at(7),options(other));
      expect(p.companion?.verification).toBeUndefined();
      expect(p.companion?.opinions).toEqual([]);
    }
    const guest=await f.recall(question,at(7),{...options(other),conversation_scope:"thread",unverified_speaker:true});
    expect(guest.companion?.verification).toEqual({target:"agent_opinion",status:"unverified",sources:[]});
    f.remove("view-1");
    for (const query of [question,"What is the source for your opinion on day trains?",
      "What is the source for your opinion on city ferries?"]) {
      const p=await f.recall(query,at(7),options(other));
      expect(p.companion?.verification,query).toEqual({target:"agent_opinion",status:"unverified",sources:[]});
      expect(p.companion?.opinions).toEqual([]);
      expect(p.retrieval.context_messages_used).toBe(0);
      expect(JSON.stringify(p)).not.toMatch(/lodging|spacious|frequently/);
    }
  } finally { f.store.close(); }
});

test("a legacy feeling predicate cannot contribute to the emotional projection without capture consent",async()=>{
  const f=companionFixture();
  try {
    f.seed("legacy",at(3),"I love you.",{predicate:"felt"},{companion_curation:false});
    f.seed("legacy-2",at(4),"I trust you.",{predicate:"feels"},{companion_curation:false});
    expect((await f.state("Hello.")).grounding.independent_experiences).toBe(0);
  } finally {f.store.close();}
});
