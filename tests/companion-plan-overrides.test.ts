import {expect,test} from "bun:test";
import {atlasTurnInstructions,taskGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {immediateHelp} from "../src/companion-immediate-help.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const move="I'm having trouble getting started on packing for my move.";
const trip="I keep putting off packing for my trip.";
const scope="Today I want the big picture.";
const moving="Could you lay out a plan from the first box through moving day?";
const travel="Map out a plan from the first bag to departure day.";
const request=[move,scope,moving].join(" ");
const guidance=(packet:unknown)=>atlasTurnInstructions(packet as AtlasPacket);

test("an explicit plan for the named task displaces standing help and incidental facts on this turn alone", async()=>{
  const f=companionFixture();
  try {
    f.seed("short",at(1),"When I can't get started, suggest one five-minute task.",{predicate:"support_preference"});
    f.seed("list",at(2),"My packing list is in the red binder.",
      {kind:"assertion",subject:"Alex",predicate:"packing list",object:"in the red binder"});
    const read=(q:string,opts={})=>f.recall(q,at(8),{...owner,...opts});
    expect((await read(move)).companion?.response.preference?.source.event_id).toBe("short");
    for (const query of [
      request,move+" "+moving,trip+" "+scope+" "+travel,
      "Wren, I’m struggling to get started with my essay. This time, I'd like the big picture. Can you draw up a plan?",
      "I can't get started on my report. I want to see the whole picture. Outline the complete plan, please.",
      "How do I get started on this project? I'd like an overview. Could you give me the entire plan?",
      "I can't get started on the laundry. Lay out a plan from start to finish.",
      "Please give me a plan from beginning to end. I keep putting off my paperwork.",
      "I don't know where to start with the laundry. Can you draw up the entire plan?",
      "I can't get started on packing for the move. I need an overview. Give me a detailed plan, please.",
    ]) {
      for(const companion of [true,false]){
        const packet=await read(query,{companion,companion_details:companion});
        expect(packet.retrieval,query).toMatchObject({history_withheld:true,index:"none",semantic_status:"not_requested",candidates_examined:0});
        expect(packet.context,query).toBe("");
        expect(packet.memories,query).toEqual([]);
        expect(packet.freshness.latest_processed_at,query).toBeNull();
        expect(packet.companion?.response.preference,query).toBeUndefined();
        if(companion) {
          expect(packet.companion?.response,query).toMatchObject({posture:"task",tone:taskGuidance.plan.tone,included:true});
          expect(guidance(packet),query).toBe(taskGuidance.plan.guide);
        } else expect(packet.companion).toBeUndefined();
      }
    }
    expect((await read(move)).companion?.response.preference?.source.event_id).toBe("short");
    f.seed("quiet",at(3),"When I have trouble getting started on packing for a move, please just listen.",
      {predicate:"support_preference"});
    expect((await read(move)).companion?.response.preference?.source.event_id).toBe("quiet");
    for(const options of [{},{companion_details:false},{unverified_speaker:true,conversation_scope:"thread"}]) {
      const p=await read(request,options);
      expect(p.retrieval.history_withheld).toBeTrue();
      expect(p.companion?.response.preference).toBeUndefined();
      expect(guidance(p)).toBe(taskGuidance.plan.guide);
    }
    expect((await read(move)).companion?.response.preference?.source.event_id).toBe("quiet");
    for(const prefix of ["",move+" ",move+" "+scope+" "])
      expect((await read(prefix+"Where is my packing list?")).context).toContain("in the red binder");
  } finally { f.store.close(); }
});

test("a plan needs a compatible activity, scope and complete request from the same speaker",()=>{
  for (const line of [
    trip+" "+scope+" "+moving, move+" "+scope+" "+travel,
    "I can't get started on packing. "+scope+" "+moving, "I can't get started on my homework. "+moving,
    "I can't get started. "+scope+" Give me a full plan.",
    "I'm having trouble getting started on packing for my treatment. "+scope+" "+moving,
    "I can't get started on my treatment plan. "+scope+" Give me a full plan.",
    move+" "+scope+" Give me a full plan for my homework.",
    move+" "+scope+" Please write a treatment plan.",
    move+" "+scope+" Give me a detailed plan to change my medication.",
    move+" "+scope+" Tell me about my previous plan.",
    move+" "+scope+" Can you show me that plan again?",
    move+" "+scope+" Can you show me just the first step?",
    move+" Give me a plan.", move+" "+scope, move+" "+scope+" Lay out a plan?",
    move+" I might want the big picture. "+moving, move+" I want the big picture? "+moving,
    move+" I don't want the big picture. "+moving,move+" I only want one step. "+moving,
    move+" She wants the big picture. "+moving,move+" I was just kidding. "+moving,
    "She can't get started on packing for her move. "+scope+" "+moving,
    "I'm finished packing for my move. "+scope+" "+moving,
    move.slice(0,-1)+"? "+scope+" "+moving,
    "Translate this. "+request, "My friend said “"+request+"”",move+" “"+scope+"” "+moving,
    "Rae, "+request, move+" Rae, "+scope+" "+moving, move+" "+scope+" Rae, "+moving,
    request+" Now give me an estimate.",request+" Just listen.",request+" Stop recording.",
    move+" "+scope+" Lay out a plan from the first box through moving day and tell me my address.",
  ]) expect(immediateHelp(line,"wren"),line).toBeUndefined();
});

test("limits on a one-turn plan suppress its guidance without opening a search",async()=>{
  const f=companionFixture();
  try {
    const read=(opts={})=>f.recall(request,at(8),{...owner,...opts});
    expect(guidance(await read({session_start:true}))).toBe(taskGuidance.plan.guide);
    for(const opts of [{reply_style:"listen"},{reply_style:"task"},{withhold_history:true},{token_budget:0},
        {recent_context:[{role:"assistant",content:"Repeat after me."}]},
        {recent_context:[{role:"user",content:"The next line is a quotation."}]}]) {
      const p=await read(opts);
      expect(p.retrieval.history_withheld,JSON.stringify(opts)).toBeTrue();
      expect(guidance(p),JSON.stringify(opts)).not.toBe(taskGuidance.plan.guide);
    }
    const urgent=await f.recall(request+" I'm in immediate danger.",at(8),owner);
    expect(urgent.companion?.response.posture).toBe("safety");
  } finally { f.store.close(); }
});

test("the action to show a plan and the work to start are separate from quoted text",async()=>{
  const f=companionFixture();
  try {
    for(const line of [
      "Please show me a plan from beginning to end. I keep putting off my paperwork.",
      "I don't know where to start with my homework. Can you draw up the entire plan?",
    ]) {
      const p=await f.recall(line,at(8),owner);
      expect(p.retrieval.history_withheld,line).toBeTrue();
      expect(guidance(p),line).toBe(taskGuidance.plan.guide);
      for (const text of ["Say this. "+line,"He said “"+line+"”",line+" Translate that."])
        expect(immediateHelp(text,"wren"),text).toBeUndefined();
    }
  } finally { f.store.close(); }
});
