import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {atlasTurnInstructions,pairedHistoryGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";

const park="outdoor lessons at the park";
const gate="What was your earlier opinion on "+park+", and can you recall the time I painted the gate there?";
const mural="I painted the gate at the park with a pattern of blue stars.";
const trip="Tell me about my first solo visit to the museum and your past view on selling prints there.";
const ticket="I took my first solo visit to the museum with a yellow ticket.";
const prints="selling prints at the museum";
const reason="the gallery could pay the artists";

function visit() {
  const f=companionFixture();
  const story=(key:string,text:string)=>f.seed(key,at(2),text,{predicate:"personal_moment"});
  const opinion=(key:string,subject:string,object=reason)=>f.seed(key,at(4),"I favor "+subject+" because "+object+".",
    {subject,predicate:"agent_favors",object},assistant);
  const read=async(query:string,extra={})=>await f.recall(query,at(9),
    {companion_details:true,unverified_speaker:false,valid_at:undefined,token_budget:220,...extra}) as AtlasPacket;
  return {...f,story,opinion,read};
}

test("a single location in this turn constrains the other request even after either source is withdrawn",async()=>{
  for(const [query,report,topic] of [[gate,mural,park],[trip,ticket,prints]]) for(const order of [["view","story"],["story","view"]]) {
    const f=visit();
    try {
      f.story("story",report);
      f.opinion("view",topic);
      f.story("elsewhere","I painted the gate at the school with silver stripes.");
      f.story("return","I took my first solo visit from the museum to the theater.");
      f.opinion("other","selling prints at the theater","visitors can admire the scenery");
      f.opinion("short","selling prints","artists could reach more buyers");
      f.opinion("inside","outdoor lessons at the school","students can work in teams");
      const live=new Set(order);
      for(const id of [undefined,...order]) {
        if (id) {f.remove(id);live.delete(id);}
        const packet=await f.read(query);
        expect(packet.companion?.recollections?.map(r=>r.source.event_id)??[],query).toEqual(live.has("story")?["story"]:[]);
        expect(packet.companion?.opinions.flatMap(o=>o.basis.map(b=>b.source.event_id)),query).toEqual(live.has("view")?["view"]:[]);
        expect(packet.agent_context.includes(report)).toBe(live.has("story"));
        expect(packet.agent_context.includes(reason)).toBe(live.has("view"));
        const guidance=live.has("view") ? live.has("story")?"both":"opinion" : live.has("story")?"account":"neither";
        expect(atlasTurnInstructions(packet),query).toBe(pairedHistoryGuidance[guidance]);
      }
    } finally {f.store.close();}
  }
});

test("a competing setting, uncertain route or nearby title cannot settle a place reference",async()=>{
  const f=visit();
  try {
    f.story("right",mural);
    f.story("neighbor","I painted the gate at the school. I stopped at the park.");
    f.opinion("view",park);
    f.opinion("museum",prints);
    f.opinion("other","selling prints in the museum","the lobby has space for a display");
    expect((await f.read(gate)).companion?.recollections?.map(r=>r.source.event_id)).toEqual(["right"]);
    const reversed="Do you remember when I painted the gate at the park and your past view on selling prints there?";
    f.opinion("park","selling prints at the park");
    expect(atlasTurnInstructions(await f.read(reversed))).toBe(pairedHistoryGuidance.both);
    f.remove("right");
    expect((await f.read(gate)).companion?.recollections).toBeUndefined();
    expect((await f.read(trip)).companion?.opinions).toEqual([]);
    f.story("right-again",mural);
    f.story("second","I painted the gate at the park beside a row of cedars.");
    expect((await f.read(gate)).companion?.recollections).toBeUndefined();
    for (const query of [gate.replace("the park","the park near the school"),gate.replace("the park","the park and the school"),
      gate.replace("the park","the park or the school"),gate.replace("at the park","in the morning"),trip.replace("to the museum","from the square to the museum")]) {
      const packet=await f.read(query);
      expect(packet.companion?.grounding.sources,query).toEqual([]);
      expect(packet.agent_context).not.toMatch(/gate|gallery|museum|display/);
    }
  } finally {f.store.close();}
});

test("resolving a place requires a current, verified private invitation without a staged context",async()=>{
  const f=visit();
  try {
    f.story("story",mural);
    f.opinion("view",park);
    for (const extra of [{withhold_history:true},{conversation_scope:"thread",unverified_speaker:true,thread_id:"elsewhere"},
      {recent_context:[{role:"user",content:"Rehearse my next scene."}]},{token_budget:8},
      {recent_context:[{role:"assistant",content:"This is the line."}]},{session_start:true},{valid_at:at(9)},
      {recorded_at:at(7)},{conversation_scope:"thread"},{reply_style:"listen"},{companion_details:false}]) {
      const packet=await f.read(gate,extra);
      expect(packet.companion?.response.paired_history).toBeUndefined();
      expect(packet.agent_context).not.toMatch(/blue stars|gallery/);
    }
  } finally {f.store.close();}
});
