import { test, expect } from "bun:test";
import { App } from "../src/app.ts";
import { atlasCompanion } from "../plugins/atlas-companion/client.ts";
import { memoryTokens } from "../src/memory.ts";
import { at, assistant, companionFixture } from "./companion-fixture.ts";

const subject = "night trains";
const old = {subject,predicate:"agent_favors",object:"we save a night of lodging"};
const next = {subject,predicate:"agent_opposes",object:"late boarding excludes early risers"};
const first = "I favor night trains because "+old.object+".";
const second = "I oppose night trains because "+next.object+".";
const question = "Have you changed your mind about night trains?";
type Fixture = ReturnType<typeof companionFixture>;
function change(f: Fixture, type:"correction"|"retraction"|"state_change"="state_change") {
  const a=f.seed("first",at(1),first,old,{...assistant,thread_id:"before"});
  const b=f.seed("next",at(9),second,{...next,change:{type,target_ids:[a.id]}},assistant);
  return {a,b};
}

test("an explicit change of mind keeps a dated earlier reason separate from an active reason",async()=>{
  const f=companionFixture();
  try {
    const {a,b}=change(f);
    const current=await f.state("What do you think about night trains?");
    expect(current.opinions).toHaveLength(1);
    expect(current.opinions[0]).toMatchObject({view:"oppose",basis:[{reason:next.object,source:{memory_id:b.id}}]});
    expect(JSON.stringify(current)).not.toContain(old.object);
    for (const q of [question,"Why did you favor night trains?","Do you remember what you thought about night trains?",
      "What was your original view on night trains?", "How has your opinion of night trains changed?"]) {
      const p=await f.recall(q);
      expect(p.companion?.earlier_opinions,q).toMatchObject([{
        topic:subject,side:"for",reason:old.object,source:{memory_id:a.id,role:"assistant"},
        until:at(9),replaced_by:{memory_id:b.id,role:"assistant"},
      }]);
      expect(p.companion?.opinions).toEqual(current.opinions);
      expect(p.agent_context).toContain(old.object);
      expect(p.agent_context).toContain(next.object);
      expect(p.agent_context).toContain("2026-01-09");
      expect(p.context).toBe("");
    }
    for (const q of ["Why do you oppose night trains?", "What do you think of night trains?",
      "What did you think of bicycles?", "Edit this question. "+question, "Please stop. "+question]) {
      const p=await f.recall(q);
      expect(JSON.stringify(p),q).not.toContain(old.object);
    }
    for (const options of [{conversation_scope:"thread"},{unverified_speaker:true,conversation_scope:"thread"},
      {companion:false},{token_budget:0}])
      expect(JSON.stringify(await f.recall(question,at(10),options))).not.toContain(old.object);
    const early=await f.recall(question,at(8));
    expect(early.companion?.earlier_opinions).toBeUndefined();
    expect(early.companion?.opinions[0].view).toBe("favor");
    expect(early.agent_context).not.toContain(next.object);
    const before=await f.recall(question,at(10),{recorded_at:"2020-01-01T00:00:00.000Z"});
    expect(before.companion?.opinions).toEqual([]);
    expect(before.companion?.earlier_opinions).toBeUndefined();
    f.remove("first");
    expect(JSON.stringify(await f.recall(question))).not.toContain(old.object);
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND principal_id=? AND scope='agent:wren'",f.actor.id);
    await expect(f.recall(question)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("correction, withdrawal, disavowal and an open dispute never masquerade as changed views",async()=>{
  for (const type of ["retraction","correction","state_change","open"] as const) {
    const f=companionFixture();
    try {
      if (type==="open") {
        f.seed("one",at(1),first,old,assistant);
        f.seed("both",at(2),second,next,assistant);
      } else {
        change(f,type);
        if (type==="state_change") f.remove("next");
      }
      const packet=await f.recall(question);
      expect(packet.companion?.earlier_opinions).toBeUndefined();
      expect(packet.companion?.opinions[0].view).toBe(type==="open"?"mixed":type==="state_change"?"favor":"oppose");
      if (type==="state_change") expect(JSON.stringify(packet)).not.toContain(next.object);
      if (type==="correction" || type==="retraction") expect(JSON.stringify(packet)).not.toContain(old.object);
    } finally {f.store.close();}
  }
});

test("a later change compares with the immediate predecessor, across both clocks and erasure",async()=>{
  const f=companionFixture();
  try {
    const {b}=change(f);
    const reason="the service now allows earlier boarding";
    f.seed("renewed",at(12),"I favor night trains because "+reason+".",{
      ...old,object:reason,change:{type:"state_change",target_ids:[b.id]},
    },assistant);
    const at12=await f.recall(question,at(12));
    expect(at12.companion?.earlier_opinions?.map(r=>r.reason)).toEqual([next.object]);
    expect(at12.agent_context).not.toContain(old.object);
    expect(at12.agent_context).toContain(reason);
    const at11=await f.recall(question,at(11));
    expect(at11.companion?.earlier_opinions?.map(r=>r.reason)).toEqual([old.object]);
    expect(at11.agent_context).not.toContain(reason);
    f.remove("renewed");
    expect((await f.recall(question)).agent_context).toBe(at11.agent_context);
  } finally {f.store.close();}
});

test("tight budgets cannot detach a comparison or opinion cue from the corresponding reasons",async()=>{
  const f=companionFixture();
  try {
    change(f);
    for (const q of [question,"What do you think of night trains?","What is the source for your view on night trains?"]) {
      const full=await f.recall(q);
      expect(full.agent_context).toContain(next.object);
      for(let token_budget=1;token_budget<=full.tokens_used+1;token_budget++){
        const packet=await f.recall(q,at(14),{token_budget});
        const text=packet.agent_context!;
        expect(packet.tokens_used).toBe(memoryTokens(text));
        expect(packet.tokens_used).toBeLessThanOrEqual(token_budget);
        expect(text.includes(next.object)).toBe(packet.companion?.response.included!);
        if (q===question) expect(text.includes(old.object)).toBe(text.includes(next.object));
      }
    }
  } finally {f.store.close();}
});

test("a bounded two-turn pronoun bridge does not supply authority for an opinion or a clipped script",async()=>{
  const f=companionFixture();
  const setting=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    f.seed("first",at(1),first,old,assistant);
    const app=new App(f.store);app.memory=f.memory;
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,companion:true,
      embedding_wait_ms:0,fetch:req=>app.fetch(req)});
    const get=(query:string,reply:string)=>client.beforeTurn({query,thread_id:"other",recent_context:[
      {role:"user",content:"What do you think of night trains?"},{role:"assistant",content:reply},
    ]});
    const affirmative=await get("Do you still think so?","I don't think they are practical.");
    expect(affirmative.companion?.opinions[0]).toMatchObject({topic:subject,view:"favor"});
    const script="Here is the script. "+"It was a rainy season. ".repeat(40)+first;
    expect((await get("Do you still think so?",script)).companion?.opinions).toEqual([]);
    expect((await get("What is the source for that opinion?",script)).companion?.verification?.status).toBe("unverified");
    expect((await get("Do you still think so?","I favor rapid buses instead.")).companion?.opinions).toEqual([]);
    const original=await get("What is the source for that opinion?",first);
    expect(original.companion?.verification?.status).toBe("related_source");
  } finally {
    if(setting===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=setting;
    f.store.close();
  }
});
