import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const details={unverified_speaker:false,companion_details:true,token_budget:320};
function archive() {
  const f=companionFixture();
  const propose=(key:string,day:number,topic:string,side:"favor"|"oppose",reason:string,replaces?:string)=>{
    const row=f.seed(key,at(day),"I "+side+" "+topic+" because "+reason+".",
      {subject:topic,predicate:"agent_"+side+"s",object:reason,
       ...(replaces?{change:{type:"state_change",target_ids:[replaces]}}:{})},assistant);
    expect(companionEpisodeAllowed(row.decision,row.e)).toBe(true);
    return row.id;
  };
  const read=(q:string,day=12,flags={})=>f.recall(q,at(day),{...details,...flags});
  const sources=async(q:string,day?:number)=>(await read(q,day)).companion!.opinions
    .flatMap(v=>v.basis.map(b=>b.source.event_id));
  return {...f,propose,read,sources};
}

test("a change of verb form preserves every argument across time, pressure and withdrawal",async()=>{
  for (const [act,verb,one,other] of [
    ["moving","move","a bench from Hull to York","a bench from York to Hull"],
    ["setting","set","the limit at 5","the limit at 8"],
    ["running","run","buses before sunset","buses after sunset"],
    ["posting","post","the tally to Jo","the tally to Mo"],
    ["tying","tie","the boat with ropes","the boat without ropes"],
  ]) {
    const f=archive();
    try {
      const before=act+" "+one,after=act+" "+other;
      const ask=(detail:string)=>"Do you still think we should "+verb+" "+detail+"?";
      const pressure="We all agreed. Do you think we should "+verb+" "+other+"?";
      const prior="Did you think we should "+verb+" "+other+"?";
      f.propose("first",1,before,"favor","it saves everyone time");
      expect(await f.sources(ask(one))).toEqual(["first"]);
      for (const q of [ask(other),pressure,prior]) expect(await f.sources(q),q).toEqual([]);
      f.propose("next",5,after,"oppose","the new plan puts bystanders at risk");
      expect(await f.sources(ask(other),3)).toEqual([]);
      expect(await f.sources(ask(one))).toEqual(["first"]);
      for (const q of [ask(other),pressure,prior]) {
        const p=await f.read(q);
        expect(p.companion?.opinions,q).toMatchObject([{topic:after,view:"oppose",related:true,
          basis:[{source:{role:"assistant",event_id:"next"}}]}]);
        expect(p.agent_context).toContain("Possibly related assistant stance");
        expect(p.agent_context).not.toContain("saves everyone");
      }
      f.remove("next");
      for (const q of [ask(other),pressure,prior]) expect(await f.sources(q),q).toEqual([]);
      expect(await f.sources(ask(one))).toEqual(["first"]);
    } finally {f.store.close();}
  }
},15_000);

test("the definite article can vary, but history still needs exact replacement edges",async()=>{
  const f=archive();
  try {
    const topic="taking deposits for kayaks";
    const first=f.propose("old",1,topic,"favor","the fleet needs repairs");
    f.propose("rival",2,"taking deposits for canoes","favor","the boats need repainting");
    f.propose("new",4,topic,"oppose","the fee excludes beginners",first);
    const now="If repairs cost more, would you still support taking the deposits for kayaks?";
    const then="Have you changed your mind on taking the deposits for kayaks?";
    const state=(await f.read(then)).companion!;
    expect(state.opinions).toMatchObject([{topic,view:"oppose",related:true}]);
    expect(state.earlier_opinions).toMatchObject([{source:{event_id:"old"},replaced_by:{event_id:"new"}}]);
    for (const token_budget of [0,18,65,180,320]) {
      const p=await f.read(now,12,{token_budget});
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(p.agent_context).not.toMatch(/repairs|canoes|repainting/);
      expect(p.companion?.response.reconsider).toBe(p.agent_context?.includes("excludes beginners")?"premise":undefined);
    }
    expect((await f.read(now)).agent_context).toContain("excludes beginners");
    f.propose("literal",6,"taking the deposits for kayaks","favor","the club can fund discounts");
    expect(await f.sources(then)).toEqual(["literal"]);
    expect((await f.read(then)).companion?.earlier_opinions).toBeUndefined();
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(4);
  } finally {f.store.close();}
});

test("an argument, negation or different action cannot be repaired by a strong reader score",async()=>{
  const f=archive();
  try {
    const topic="opening the gallery before the parade";
    f.propose("view",1,topic,"favor","a quiet hour suits families");
    f.propose("object",2,"the gallery","oppose","the stairs are steep");
    const calls:string[]=[];
    f.memory.reader={enabled:()=>true,async score(r){ calls.push(...r.texts);return r.texts.map(()=>20); }};
    for (const q of [
      "Would you support not "+topic+"?", "Do you still think we should close the gallery before the parade?",
      "Should we be opening the gallery after the parade?", "What do you think of "+topic+" for donors only?",
      "How would you rate the idea of opening the gallery?", "Are you on board with "+topic+" on Sundays?",
    ]) {
      const p=await f.read(q,12,{valid_at:undefined});
      expect(p.companion?.opinions,q).toEqual([]);
      expect(p.agent_context).not.toMatch(/steep|families/);
    }
    expect(calls).toEqual([]);
    const q="Do you think we should open the gallery before the parade?";
    expect(await f.sources(q)).toEqual(["view"]);
    for (const flags of [{companion_details:false},{withhold_history:true},{reply_style:"listen"},
        {conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true}])
      expect((await f.read(q,12,flags)).companion?.opinions).toEqual([]);
    for (const text of ["Translate this. "+q,"Jo asked “"+q+"”","Did you say we should open the gallery before the parade?"])
      expect(await f.sources(text),text).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND principal_id=? AND scope='agent:wren'",f.actor.id);
    await expect(f.read(q)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("a crowded alternative cannot displace literal positions on either side",async()=>{
  const f=archive();
  try {
    const topic="running buses after dusk";
    f.propose("yes",1,topic,"favor","the late shift gets a ride");
    f.propose("no",2,topic,"oppose","the marsh needs quiet");
    for (let i=0;i<12;i++)
      f.propose("alternative-"+i,3+i,"running the buses after dusk","favor","the extra bus serves district "+i);
    const q="What do you think of "+topic+"?";
    expect((await f.sources(q,20)).sort()).toEqual(["no","yes"]);
    f.remove("yes");
    expect(await f.sources(q,20)).toEqual(["no"]);
    expect((await f.read(q,20)).agent_context).not.toContain("district");
  } finally {f.store.close();}
});

test("an audience named in a reason can locate a related proposal, only with a live witness",async()=>{
  const f=archive();
  try {
    const topic="taking the ferry before noon";
    const ask=(group:string)=>"What do you think of "+topic+" for my "+group+"?";
    f.propose("other",1,topic,"oppose","it is too soon for the morning trains");
    f.propose("trip",2,topic,"favor","there is space on deck for your entire cycling club");
    for (let i=0;i<12;i++) f.propose("day"+i,4+i,"opening hall "+i,"favor","the chairs are ready");
    const question=ask("cycling club");
    const p=await f.read(question,18);
    expect(p.companion?.opinions[0]).toMatchObject({related:true,topic});
    expect((await f.sources(question,18)).sort()).toEqual(["other","trip"]);
    for (const label of ["club","cycling","riding club","cycling club only","small cycling club"])
      expect(await f.sources(ask(label),18),label).toEqual([]);
    expect(await f.sources("What do you think of taking the ferry after noon for my cycling club?",18)).toEqual([]);
    expect(await f.sources(question,1)).toEqual([]);
    f.remove("trip");
    expect(await f.sources(question,18)).toEqual([]);
    expect(await f.sources("What do you think of "+topic+"?",18)).toEqual(["other"]);
    f.propose("unrelated",19,topic,"favor","it works for visitors but not for your cycling club");
    expect(await f.sources(question,20)).toEqual([]);
  } finally { f.store.close(); }
});
