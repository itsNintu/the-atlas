import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";
import type {ReadRequest} from "../src/companion-reader.ts";
import {revisit} from "../src/companion-revisit.ts";
import {atlasCompanion,atlasTurnInstructions,pairedHistoryGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";

const dawn="opening the garden at dawn",reason="quiet paths suit our older walkers";
const story="I lost my amber scarf at the garden with Imogen. A gardener brought it back at noon.";
const paired="Where did you land on "+dawn+"? Tell me about my amber scarf with Imogen.";
const owner={companion_details:true,unverified_speaker:false,valid_at:undefined,token_budget:320};

function visit() {
  const f=companionFixture();
  function view(id:string,subject:string,object:string){
    f.seed(id,at(3),"I favor "+subject+" because "+object+".",
      {subject,predicate:"agent_favors",object},assistant);
  }
  view("park","the garden","the flowers are lovely");
  view("dawn",dawn,reason);
  f.seed("neighbor",at(2),"I lost my amber scarf at the garden with Hal. A child returned it in April.",{predicate:"personal_moment"});
  f.seed("scarf",at(4),story,{predicate:"personal_moment"});
  const ask=(q:string,opt={})=>f.recall(q,at(5),{...owner,...opt});
  return {...f,view,ask};
}

test("a direct retrospective invitation can name a position and a first-person account independently",async()=>{
  for(const order of [["scarf","dawn"],["dawn","scarf"]]) {
    const f=visit();
    try {
      const active=new Set(order);
      for(const removed of [undefined,...order]) {
        if (removed) {active.delete(removed);f.remove(removed)}
        for(const q of [paired,"Remind me of my story about the amber scarf with Imogen and your old judgment on "+dawn+"."]) {
          const p=await f.ask(q);
          const state=p.companion!;
          expect(p.agent_context,q).not.toMatch(/flowers|lovely|child returned|April/);
          expect(state.opinions.flatMap(o=>o.basis.map(b=>b.source.event_id))).toEqual(active.has("dawn")?["dawn"]:[]);
          expect(state.recollections?.map(r=>r.source.event_id)??[]).toEqual(active.has("scarf")?["scarf"]:[]);
          expect(p.agent_context!.includes(reason)).toBe(active.has("dawn"));
          expect(p.agent_context!.includes(story)).toBe(active.has("scarf"));
          expect(state.response.paired_history).toBe(true);
          const which=active.has("dawn") ? active.has("scarf")?"both":"opinion" : active.has("scarf")?"account":"neither";
          expect(atlasTurnInstructions(p as AtlasPacket)).toBe(pairedHistoryGuidance[which]);
          expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
        }
      }
    } finally {f.store.close()}
  }
});

test("neither an omitted condition nor the wrong person, date or order can be repaired by a similar story",async()=>{
  const f=visit();
  try {
    const ask="How did you feel about "+dawn+"? Tell me about my ";
    for(const detail of ["amber scarf with Asha","amber scarf in 1992","first amber scarf","amber scarf in the garden",
      "amber scarf with Imogen on Monday"]) {
      const p=await f.ask(ask+detail+".");
      expect(p.companion?.recollections,detail).toBeUndefined();
      expect(p.agent_context).not.toContain("scarf");
    }
    const alone=await f.ask("Did you think "+dawn+" made sense?");
    expect(alone.agent_context).toContain(reason);
    expect(alone.agent_context).not.toContain("scarf");
    expect(alone.companion?.recollections).toBeUndefined();
    for(const options of [{withhold_history:true},{conversation_scope:"thread",thread_id:"away"},
      {conversation_scope:"thread",thread_id:"away",unverified_speaker:true},
      {token_budget:15},{recent_context:[{role:"user",content:"Role-play the next scene with me."}]}]) {
      const p=await f.ask(paired,options);
      expect(p.agent_context).not.toMatch(/walkers|garden|scarf|Imogen|April/);
      expect(p.companion?.response.paired_history).toBeUndefined();
    }
  } finally {f.store.close()}
});

test("combined guidance follows what fit on this read and cannot be reused with fewer permissions",async()=>{
  const f=visit();
  try {
    const packet=await f.ask(paired) as AtlasPacket;
    const seen=new Set<string>();
    for (const token_budget of [0,15,50,68,80,90,packet.tokens_used-1,packet.tokens_used]) {
      const p=await f.ask(paired,{token_budget}) as AtlasPacket;
      const reply=atlasTurnInstructions(p);
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      if (!p.companion?.response.included) expect(reply).toBe("");
      else expect(reply).toBe(p.agent_context.includes(story) ? pairedHistoryGuidance.both : pairedHistoryGuidance.opinion);
      seen.add(reply);
    }
    expect(seen).toEqual(new Set(["",pairedHistoryGuidance.both,pairedHistoryGuidance.opinion]));
    for(const options of [{session_start:true},{reply_style:"listen"},{companion_details:false},{unverified_speaker:true,conversation_scope:"thread"}])
      expect((await f.ask(paired,options)).companion?.response.paired_history).toBeUndefined();
    const read=(patch={},turn={},client={})=>atlasCompanion({
      endpoint:"http://localhost/mcp",token:"only-tests",companion:true,companion_details:true,...client,
      fetch:async req=>Response.json({jsonrpc:"2.0",id:(await req.json() as any).id,result:{
        _meta:{"atlas/host-v1":{guest:false,curation:false}},
        structuredContent:{...packet,retrieval:{...packet.retrieval,...patch}},
      }}),
    }).beforeTurn({thread_id:"home",query:paired,token_budget:packet.token_budget,...turn});
    expect(atlasTurnInstructions(await read({reader_status:"scored",reader_ms:12}))).toBe(pairedHistoryGuidance.both);
    for (const patch of [{conversation_scope:"thread"},{history_withheld:true},{capture_paused:true}])
      await expect(read(patch)).rejects.toMatchObject({code:"protocol"});
    for (const turn of [{session_start:true},{reply_style:"listen"},{companion:false},{withhold_history:true}])
      await expect(read({},turn)).rejects.toMatchObject({code:"protocol"});
    for (const client of [{companion_details:false},{unverified_speaker:true}])
      await expect(read({},{},client)).rejects.toMatchObject({code:"protocol"});
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read'",f.actor.id);
    await expect(f.ask(paired)).rejects.toMatchObject({status:403});
  } finally {f.store.close()}
});

test("a private topic comparison needs permission, a current candidate and a consistent second reading",async()=>{
  const f=visit();
  const q="Where did you stand on letting visitors in at sunrise?";
  try {
    expect((await f.ask(q)).companion?.opinions).toEqual([]);
    const calls:ReadRequest[]=[];
    f.memory.reader={enabled:()=>true,async score(r,canSend){
      expect(canSend()).toBe(true);
      calls.push(r);
      return r.texts.map(t=>t===dawn?20:-20);
    }};
    for(const opts of [{withhold_history:true},{unverified_speaker:true,conversation_scope:"thread"},
      {token_budget:80},{companion_details:false},{session_start:true},{valid_at:at(6)},
      {reply_style:"listen"},{recent_context:[{role:"assistant",content:"The story was part of my script."}]}])
      await f.ask(q,opts);
    expect(calls).toEqual([]);
    const a=await f.ask(q);
    expect(calls).toEqual([{kind:"topics",query:q,texts:[dawn,"the garden"]}]);
    expect(a.companion?.opinions).toMatchObject([{topic:dawn,related:true}]);
    expect(a.agent_context).toContain("Possibly related assistant stance");
    expect(a.agent_context).not.toMatch(/scarf|flowers/);
    f.memory.reader={enabled:()=>true,async score(r){
      f.remove("dawn");
      return r.texts.map(t=>t===dawn?20:-20);
    }};
    await expect(f.ask(q)).rejects.toMatchObject({code:"memory_context_changed"});
    f.memory.reader=undefined;
    expect((await f.ask(q)).companion?.opinions).toEqual([]);
  } finally {f.store.close()}
});

test("a reader with extreme scores cannot swap the action, endpoints or a named condition",async()=>{
  const f=visit();
  try {
    f.view("route","moving the bench from the deck to the porch","the awning would protect the paint");
    const calls:ReadRequest[]=[];
    f.memory.reader={enabled:()=>true,async score(r){calls.push(r);return r.texts.map(t=>t.startsWith("opening")?20:-20)}};
    for(const t of ["opening the garden at dusk","closing the garden at dawn",dawn+" for children only"]) {
      const p=await f.ask("Did you support "+t+"?");
      expect(p.companion?.opinions).toEqual([]);
      expect(calls.some(r=>r.texts.includes(dawn))).toBe(false);
    }
    calls.length=0;
    const p=await f.ask("What was your stance on moving the bench from the porch to the deck?");
    expect(calls.some(r=>r.texts.some(t=>t.startsWith("moving")))).toBe(false);
    expect(p.agent_context).not.toContain("awning");
    for(const q of ["What did Ada think of "+dawn+"?",
      "I remember your position on "+dawn+" and I'm not asking about it.",
      "Can you translate your old take on "+dawn+"?",
      "She asked: “What was your opinion of "+dawn+"?”",
      "Do you remember your take on "+dawn+"? How many letters in that question?"])
      expect(revisit(q,"wren"),q).toBeUndefined();
  } finally {f.store.close()}
});
