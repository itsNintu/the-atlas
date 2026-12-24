import { test, expect } from "bun:test";
import { companionEpisodeAllowed, directView } from "../src/companion-contract.ts";
import { memoryTokens } from "../src/memory.ts";
import { now } from "../src/store.ts";
import { companionFixture, at, assistant } from "./companion-fixture.ts";

const topic = "Night trains";
const why = "a quiet morning starts in a new city";
const objection = "the shared rooms limit privacy";
const favor = {subject: topic, predicate: "agent_favors", object: why};
const against = {subject: topic, predicate: "agent_opposes", object: objection};
const pro = "I prefer night trains because " + why + ".";
const con = "I oppose night trains because " + objection + ".";
const question = "What do you think about night trains?";

test("an assistant view is not a popularity vote and needs topic and rationale in the same statement",async()=>{
  const f=companionFixture();
  try {
    f.seed("user",at(1),pro,favor);
    f.seed("proxy",at(2),pro,favor,{role:"inter_agent",author_id:"agent:proxy"});
    f.seed("misattributed",at(3),pro,favor,{role:"assistant",author_id:"agent:other"});
    f.seed("fiction",at(4),'She said "'+pro+'"',favor,assistant);
    f.seed("general",at(5),"I think you make a strong case. She said: "+pro,favor,assistant);
    f.seed("wrong-side",at(6),pro.replace("prefer","oppose"),favor,assistant);
    f.seed("wrong-topic",at(7),"I prefer red apples. "+con,favor,assistant);
    f.seed("wrong-reason",at(8),pro,{...favor,object:"I can see the stars"},assistant);
    f.seed("noise",at(9),pro,{...favor,kind:"hypothesis"},assistant);
    const empty=await f.recall(question);
    expect(empty.companion?.opinions).toEqual([]);
    expect(empty.agent_context).not.toContain(why);
    expect(empty.agent_context).toContain("No established view");
    const support=f.seed("first",at(10),pro,favor,assistant);
    const first=await f.recall(question);
    expect(first.companion?.opinions[0]).toMatchObject({topic,view:"favor"});
    expect(first.companion?.opinions[0].basis[0]).toMatchObject({reason:why, source:{memory_id:support.id,role:"assistant"}});
    expect(first.companion?.response.opinions_included).toBe(1);
    expect(first.agent_context?.split(why)).toHaveLength(2);
    for(let i=11;i<16;i++) f.seed("person-"+i,at(i),con,against);
    const later=await f.state(question);
    expect(later.opinions).toEqual(first.companion!.opinions);
    expect((await f.state("What do you think about freight trains?")).opinions).toEqual([]);
    expect((await f.state("I really like night trains.")).opinions).toEqual([]);
    f.remove("first");
    expect((await f.state(question)).opinions).toEqual([]);
  } finally { f.store.close(); }
});

test("mixed views show both reasons, changed views respect both clocks, and forgetting restores live evidence",async()=>{
  const f=companionFixture();
  try {
    const first=f.seed("initial",at(1),pro,favor,assistant);
    const prior=await f.state(question);
    const other=f.seed("counter",at(4),con,against,assistant);
    const mixed=await f.state(question);
    expect(mixed.opinions[0].view).toBe("mixed");
    expect(mixed.opinions[0].basis.map(x=>x.reason).sort()).toEqual([why,objection].sort());
    expect(Math.abs(mixed.opinions[0].lean)).toBeLessThan(Math.abs(prior.opinions[0].lean));
    expect((await f.state(question,at(2))).opinions[0].view).toBe("favor");
    const stamp=at(10);
    f.store.run("INSERT INTO memory_changes VALUES (?,?,?,?,?,?,?)", "shift", other.e.id,first.id,other.id,"state_change",stamp,now());
    expect((await f.state(question,at(9))).opinions[0].view).toBe("mixed");
    expect((await f.state(question,stamp)).opinions[0].view).toBe("oppose");
    f.remove("counter");
    expect(await f.state(question)).toEqual(prior);
    f.seed("correction",at(12),con,{...against,change:{type:"correction", target_ids:[first.id]}},assistant);
    expect((await f.state(question,at(3))).opinions).toEqual([]);
    expect((await f.state(question)).opinions[0].view).toBe("oppose");
    const reason="both privacy and the morning matter";
    f.seed("correction",at(12),"I am torn about night trains because "+reason+".",
      {subject:topic, predicate:"agent_undecided",object:reason,change:{type:"retraction",target_ids:[first.id]}},{...assistant,revision:2});
    expect((await f.state(question)).opinions[0]).toMatchObject({view:"unsettled",evidence:{for:0,against:0,uncertainty:1}});
  } finally {f.store.close();}
});

test("articulated values inform new judgments without becoming invented topic opinions",async()=>{
  const f=companionFixture();
  try {
    const reason="it gives people room to choose";
    f.seed("value",at(1),"I value autonomy because "+reason+".",{subject:"autonomy",predicate:"agent_values",object:reason},assistant);
    const packet=await f.recall("What matters to you?");
    expect(packet.companion?.principles).toHaveLength(1);
    expect(packet.companion?.principles[0]).toMatchObject({topic:"autonomy", reason, source:{event_id:"value"}});
    const view=await f.recall(question);
    expect(view.companion?.opinions).toEqual([]);
    expect(view.agent_context).toContain("autonomy");
    expect(view.agent_context).toContain(reason);
    expect((await f.state("Where is the locket?")).principles).toEqual([]);
    expect((await f.recall("Goodbye.")).agent_context).not.toContain(reason);
    f.remove("value");
    expect((await f.state(question)).principles).toEqual([]);
  }finally{f.store.close();}
});

test("an older topical position stays retrievable among unrelated newer reactions and opinions",async()=>{
  const f=companionFixture();
  try {
    f.store.transaction(()=>{
      f.seed("anchor",at(1),pro,favor,assistant);
      for(let i=0;i<150;i++){
        const name="night classes "+i;
        const reason="they are small and easy to reach";
        f.seed("preference-"+i,at(2+i%15),"I favor "+name+" because "+reason+".",
          {subject:name,predicate:"agent_favors",object:reason},assistant);
        f.seed("feeling-"+i,at(2+i%15),"I am grateful.");
      }
    });
    const state=await f.state(question);
    expect(state.opinions.map(x=>x.topic)).toEqual([topic]);
    expect(state.grounding.window_full).toBe(true);
    expect(state.grounding.sources.length).toBeLessThanOrEqual(8);
  }finally{f.store.close();}
});

test("the budget covers complete factual and companion lines, optional projection never steals factual budget",async()=>{
  const f=companionFixture();
  try {
    f.seed("policy",at(1),"Cedar Books allows night trains on the travel plan.",
      {kind:"assertion",scope:"business:alex",subject:"Cedar Books",predicate:"allows",object:"night trains"});
    f.seed("position",at(2),pro,favor,assistant);
    for (const token_budget of [0,1,6,12,24,32,46,64,96,120,160,256,1200]) {
      const full=await f.recall(question,at(20),{token_budget});
      const compact=await f.recall(question,at(20),{token_budget,response_format:"native-v1"});
      expect(full.agent_context).toBe(compact.agent_context!);
      expect(full.companion).toEqual(compact.companion);
      expect(full.tokens_used).toBe(memoryTokens(full.agent_context!));
      expect(full.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(full.agent_context!.startsWith(full.context)).toBe(true);
      if (token_budget === 0) expect(full.companion).toBeNull();
      if (full.companion?.response.opinions_included) expect(full.agent_context).toContain(why);
      else expect(full.agent_context).not.toContain(why);
      if (token_budget > 32) expect(full.context).toContain("Cedar Books");
    }
  } finally { f.store.close(); }
});

test("invalid and quoted private claims do not pass the native episode guard",()=>{
  const d={...favor,kind:"episode" as const,scope:"agent:wren",object_entity:false};
  const e={...assistant,agent_id:"wren",content:pro};
  expect(companionEpisodeAllowed(d,e)).toBe(true);
  for(const claim of [{...d,scope:"user:alex"},{...d,kind:"hypothesis" as const},{...d,subject:"unrelated"},
    {...d,derived_from:["copy"]},{...d,object_entity:true},{...d,object:"unsourced reason"}])
    expect(companionEpisodeAllowed(claim,e)).toBe(false);
  for(const content of ['"' + pro + '"',"A fictional scene: "+pro,"Transcript:\n"+pro, "I prefer rail. She said: "+pro,
    "I do not prefer night trains because "+why+".","I think people argue that "+pro,pro.replace("trains","classes")])
    expect(directView(content,d.predicate,topic,why),content).toBe(false);
  expect(companionEpisodeAllowed(d,{...e,role:"user",author_id:"alex"})).toBe(false);
  expect(companionEpisodeAllowed({...d,predicate:"ordinary_note"},e)).toBe(true);
});
