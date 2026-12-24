import { expect, test } from "bun:test";
import { atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { memoryTokens } from "../src/memory.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const subject = "evening glass workshops";
const old = {subject, predicate:"agent_opposes", object:"the last bus leaves before cleanup ends"};
const current = {subject, predicate:"agent_favors", object:"a shuttle now runs after closing"};
const statement = "I oppose "+subject+" because "+old.object+".";
const owner = {companion_details:true, unverified_speaker:false, token_budget:500};
const question = "What made you oppose "+subject+"?";
type Fixture = ReturnType<typeof companionFixture>;
function change(f:Fixture) {
  const initial=f.seed("objection",at(1),statement,old,{...assistant,thread_id:"earlier"});
  f.seed("support",at(7),"I favor "+subject+" because "+current.object+".",{
    ...current,change:{type:"state_change",target_ids:[initial.id]},
  },assistant);
}

test("a direct reason belongs to the assistant that voiced it, even when the question reverses the premise",async()=>{
  const f=companionFixture();
  try {
    f.seed("owner",at(1),statement,old);
    f.seed("other",at(2),statement,old,{...assistant,author_id:"agent:other"});
    f.seed("proxy",at(3),statement,old,{role:"inter_agent",author_id:"agent:wren"});
    f.seed("script",at(4),"In my novel: "+statement,old,assistant);
    f.seed("quoted",at(5),"She said, “"+statement+"”",old,assistant);
    f.seed("opt-out",at(6),statement,old,{...assistant,companion_curation:false});
    const gap=await f.recall(question,at(8),owner);
    expect(gap.companion?.opinions).toEqual([]);
    expect(gap.companion?.response.unverified_view).toBe(true);
    expect(atlasTurnInstructions(gap as AtlasPacket)).toContain("unverified");
    expect(gap.agent_context).not.toContain(old.object);
    f.seed("answer",at(9),statement,old,assistant);
    const control=await f.recall("Why did you oppose "+subject+"?",at(10),owner);
    for (const ask of [question,"What led you to support "+subject+"?",
      "What prompted you to object to "+subject+"?", "Wren, what made you oppose “"+subject+"”?"]) {
      const packet=await f.recall(ask,at(10),owner);
      expect(packet.agent_context,ask).toBe(control.agent_context);
      expect(packet.companion?.opinions).toMatchObject([{topic:subject,view:"oppose",
        basis:[{source:{event_id:"answer",role:"assistant"},side:"against",reason:old.object}]}]);
      expect(packet.agent_context).toContain("I oppose "+subject);
      expect(atlasTurnInstructions(packet as AtlasPacket)).not.toContain(subject);
    }
    f.remove("answer");
    expect((await f.state(question,at(10),owner)).opinions).toEqual([]);
  } finally { f.store.close(); }
});

test("only the named proposal answers a reason question, with no substituted preference, value or account",async()=>{
  const f=companionFixture();
  try {
    for(const [i,topic] of [subject,"glass workshops","morning glass workshops","cancelling "+subject].entries())
      f.seed("proposal-"+i,at(i+1),"I oppose "+topic+" because "+old.object+".",{...old,subject:topic},assistant);
    f.seed("preference",at(6),"I prefer "+subject+" because I work in the morning.",
      {kind:"assertion",subject:"Alex",predicate:"prefers",object:subject});
    f.seed("value",at(7),"I value autonomy because everyone deserves a choice.",
      {subject:"autonomy",predicate:"agent_values",object:"everyone deserves a choice"},assistant);
    f.seed("story",at(8),"I missed the bus home from evening glass workshops.",{predicate:"personal_moment"});
    const settings={...owner,recent_context:[{role:"assistant",content:statement}]};
    for(const q of ["What made you oppose ","Why did you oppose ","What convinced you to vote against "]) {
      for(const target of ["midday glass workshops","evening glass exhibitions","extending "+subject,
          subject+" for children","cancelling morning glass workshops"]) {
        const packet=await f.recall(q+target+"?",at(10),settings);
        expect(packet.companion?.response.unverified_view,target).toBe(true);
        expect(packet.companion?.opinions).toEqual([]);
        expect(packet.companion?.principles).toEqual([]);
        expect(packet.companion?.recollections).toBeUndefined();
        expect(packet.memories).toEqual([]);
        expect(packet.agent_context).not.toContain(old.object);
      }
      const own=await f.recall(q+subject+"?",at(10),settings);
      expect(own.companion?.opinions.map(v=>v.basis[0].source.event_id)).toEqual(["proposal-0"]);
      expect(own.companion?.principles).toEqual([]);
      expect(own.context).toBe("");
      expect(own.companion?.recollections).toBeUndefined();
    }
    f.remove("proposal-0");
    expect((await f.state(question,at(10),settings)).opinions).toEqual([]);
  } finally { f.store.close(); }
});

test("past and present reasons follow the recorded change, even under a false premise or a tight budget",async()=>{
  const f=companionFixture();
  try {
    change(f);
    for(const ask of [question, "What made you support "+subject+" initially?", "What first made you oppose "+subject+"?", "How come you opposed "+subject+"?",
        "What led you to reject "+subject+" at first?", "Why were you against "+subject+"?",
        "What were your reasons for opposing "+subject+"?", "Could you remind me why you opposed "+subject+"?",
        "Why did you initially support "+subject+"?", "What made you oppose "+subject+", and what changed?"]) {
      const packet=await f.recall(ask,at(11),owner);
      expect(packet.companion?.earlier_opinions,ask).toMatchObject([{side:"against",source:{event_id:"objection"},
        reason:old.object,until:at(7),replaced_by:{event_id:"support"}}]);
      expect(packet.companion?.opinions).toMatchObject([{view:"favor",basis:[{side:"for",reason:current.object}]}]);
      expect(packet.agent_context).toContain("I opposed it because "+old.object);
      expect(packet.agent_context).toContain("I favor it because "+current.object);
    }
    for(const ask of ["What makes you favour "+subject+"?", "Why are you in favor of "+subject+"?",
        "Why do you support "+subject+"?", "What made you back "+subject+" now?"]) {
      const packet=await f.recall(ask,at(11),owner);
      expect(packet.agent_context,ask).toContain(current.object);
      expect(JSON.stringify(packet)).not.toContain(old.object);
    }
    for(const token_budget of [8,48,64,96,160,500]) {
      const packet=await f.recall(question,at(11),{token_budget});
      expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
      expect(packet.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(packet.agent_context!.includes(current.object)).toBe(packet.agent_context!.includes(old.object));
    }
    expect((await f.state(question,at(5),owner)).opinions[0].view).toBe("oppose");
    for(const settings of [{conversation_scope:"thread"},{unverified_speaker:true,conversation_scope:"thread"},
      {recorded_at:"2020-01-01T00:00:00.000Z"},{reply_style:"listen"},{reply_style:"task"}])
      expect((await f.recall(question,at(11),{...owner,...settings})).agent_context).not.toContain(old.object);
    for (const reply_style of ["task","listen"]) {
      const hidden=await f.state(question,at(11),{...owner,reply_style});
      expect(hidden.opinions).toEqual([]);
      expect(hidden.earlier_opinions).toBeUndefined();
    }
    f.remove("objection");
    expect(JSON.stringify(await f.recall(question,at(11),owner))).not.toContain(old.object);
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND principal_id=? AND scope='agent:wren'",f.actor.id);
    await expect(f.recall(question,at(11),owner)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally { f.store.close(); }
});

test("a different speaker, a script or an editing task cannot invite the agent's private reasons",async()=>{
  const f=companionFixture();
  try {
    change(f);
    for(const ask of ["What made Mara oppose "+subject+"?", "Mara, why did you oppose "+subject+"?",
      "What made you think I opposed "+subject+"?", "What made you believe my sister supported "+subject+"?",
      "Why do you think he opposed "+subject+"?", "What convinced her to support "+subject+"?",
      "“"+question+"”","She asked: "+question,"In my novel: "+question,"Translate this. "+question,
      "Pretend you are another person. "+question,"Assistant: "+question,
      "No personal details. "+question, "Please stop. "+question,"I'm sharing my screen. "+question]) {
      const packet=await f.recall(ask,at(11),owner);
      expect(packet.companion?.opinions,ask).toEqual([]);
      expect(packet.companion?.earlier_opinions).toBeUndefined();
      expect(packet.agent_context).not.toContain(old.object);
      expect(packet.agent_context).not.toContain(current.object);
    }
    f.seed("mine",at(9),"I prefer "+subject+".",
      {kind:"assertion",subject:"Alex",predicate:"prefers",object:subject});
    const user=await f.recall("What makes you think I prefer "+subject+"?",at(11),owner);
    expect(user.companion?.verification).toMatchObject({target:"user_statement",status:"related_source",
      sources:[{event_id:"mine",role:"user"}]});
    expect(user.companion?.opinions).toEqual([]);
    const source=await f.recall("What is the source for your opinion on "+subject+"?",at(11),owner);
    expect(source.companion?.verification).toMatchObject({target:"agent_opinion",status:"related_source",
      sources:[{event_id:"support"}]});
    expect(source.companion?.earlier_opinions).toBeUndefined();
  } finally {f.store.close();}
});
