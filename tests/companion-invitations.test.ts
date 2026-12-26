import { expect, test } from "bun:test";
import { discriminateViews } from "../scripts/companion-view-discrimination.ts";
import { companionSeasons } from "../scripts/companion-agent-seasons.ts";
import { episodeSweep } from "../scripts/companion-longitudinal.ts";
import { eventBinding } from "../src/companion-bindings.ts";
import { memoryTokens } from "../src/memory.ts";
import { projectCompanion } from "../src/companion.ts";
import { responseTurn } from "../src/companion-cues.ts";
import { at, assistant, companionFixture } from "./companion-fixture.ts";

test("a style suggestion cannot displace a supported argument or invent one",async()=>{
  const f=companionFixture();
  try {
    const subject="extending morning ferry service",object="it leaves space in the budget for maintenance";
    f.seed("proposal",at(2),"I favor "+subject+" because "+object+".",
      {subject,predicate:"agent_favors",object},assistant);
    const query="I'm sold on morning ferry service. Would you go for it?";
    const settings={unverified_speaker:false,companion_details:true};
    const supported=await f.recall(query,at(8),{...settings,reply_style:"independent_view"});
    expect(supported.agent_context).toContain(object);
    expect(supported.companion!.response.style_source).toBe("host");
    for (const reply_style of ["listen","task","respect_boundary","let_go"])
      expect((await f.recall(query,at(8),{...settings,reply_style})).agent_context).not.toContain(object);
    const direct=(text:string)=>projectCompanion(f.memory,f.actor,{
      workspace:f.actor.workspace_id,agent:"wren",thread:"home",query:text,
      validAt:at(8),recordedAt:new Date().toISOString(),details:true,
      preference:{source:"semantic",style:"accountability"},
    },responseTurn(text),"",0,220,memoryTokens);
    expect(direct(query).agent_context).toContain(object);
    expect(direct(query).companion.response.posture).toBe("independent_view");
    expect(direct(query.replace("morning","evening")).companion.opinions).toEqual([]);
    f.remove("proposal");
    expect(direct(query).companion.opinions).toEqual([]);
  } finally { f.store.close(); }
});

test("invitations keep sixteen sets of similar proposals separate across absence, erasure and time", async()=>{
  const {score,errors}=await discriminateViews();
  expect(errors).toEqual([]);
  expect(Object.keys(score)).toHaveLength(13);
  for (const [category,result] of Object.entries(score))
    expect(result,category).toEqual({right:16,count:16,unrelated:0});
},30_000);

test("asking whether a particular actor intervened requires evidence for that role",()=>{
  const matches=eventBinding("did the school office manager ever ask about our chalk mural",new Set());
  expect(matches("i spoke to the school office manager about our chalk mural")).toBe(true);
  for (const line of [
    "we made a chalk mural next to the school office",
    "a school team manager asked about our chalk mural",
    "i saw the office manager after school at our chalk mural",
  ]) expect(matches(line)).toBe(false);
});

test("a question about a practice invites the assistant’s specific value without importing an unrelated ideal",async()=>{
  const f=companionFixture();
  try {
    const seed=(id:string,subject:string,object:string)=>f.seed(id,at(2),"I value "+subject+" because "+object+".",
      {subject,predicate:"agent_values",object},assistant);
    const reason="a margin leaves room to sketch a route";
    seed("practice","printed maps",reason);
    seed("audience","thanking volunteers by name","it recognizes individual contributions");
    seed("value","empathy","it makes space for each perspective");
    const ask=(query:string,details=true)=>f.recall(query,at(8),{companion_details:details,unverified_speaker:false});
    const question="What's the appeal of a paper map for you?";
    const answer=await ask(question);
    expect(answer.companion!.response.posture).toBe("independent_view");
    expect(answer.agent_context).toContain(reason);
    expect(answer.agent_context).not.toContain("empathy");
    expect(answer.companion!.opinions).toEqual([]);
    expect(answer.companion!.response.principles_included).toBe(1);
    expect((await ask("What is important to you about how volunteers are thanked?")).agent_context)
      .toContain("individual contributions");
    for(const q of ["What is important to you about how staff are thanked?",
      "What's the appeal of a digital map for you?","What's the appeal of a printed book for you?",
      "What is important to you about thanking volunteers by email?",
      "Can you translate ‘What's the appeal of a paper map for you?’"]) {
      const r=await ask(q);
      expect(r.companion!.principles,q).toEqual([]);
    }
    expect((await ask(question,false)).agent_context).not.toContain(reason);
    f.remove("practice");
    expect((await ask(question)).companion!.principles).toEqual([]);
  } finally {f.store.close();}
});

for (const [story,questions,minimum,extras] of [["viewpoints",67,66,0],["island",65,59,1],["weave",65,51,0]] as const) {
  test(story+" keeps an account, an invitation and a later revision in their own voices",async()=>{
    const rows=await companionSeasons(story);
    expect(rows).toHaveLength(questions);
    let used=0,unrelated=0;
    for (const row of rows) {
      const wanted=row.expected_sources??[];
      if (!wanted.length) expect(row.packed_sources,row.label).toEqual([]);
      for (const key of row.packed_sources) {
        expect(row.source_messages,row.label).toContain(key);
        expect(row.skipped_sources??[],row.label).not.toContain(key);
        if (wanted.includes(key)) used++;
        else unrelated++;
      }
      expect(row.tokens).toBe(memoryTokens(row.agent_context));
      expect(row.tokens).toBeLessThanOrEqual(220);
    }
    expect(used).toBeGreaterThanOrEqual(minimum);
    expect(unrelated).toBeLessThanOrEqual(extras);
    const find=(name:string)=>rows.find(row=>row.label===name)!;
    if (story==="viewpoints") {
      const appeal=find("A small ally");
      expect(appeal.packed_sources).toEqual(["many_hands","new_stars"]);
      expect(appeal.agent_context).toContain("came later");
      expect(appeal.agent_context).not.toContain("box of old tram buttons");
      const original=find("Through the mist");
      expect(original.agent_context).toContain("came earlier");
      expect(original.turn_instructions).toContain("your opinion");
      expect(find("The casting vote").packed_sources).toEqual([]);
      expect(new Set(find("A way to say yes").packed_sources)).toEqual(new Set(["bell_pause","opt_in","bell_card"]));
    } else if (story==="island") {
      // Backdating the account cannot make the already stored opinion
      // its next reply. Keep that loss visible in the withdrawal report.
      const sweep=await episodeSweep(story,[find("island19")]);
      expect(sweep).toMatchObject({probes:1,present_hits:1,reordered:1,changed_after_deletion:0,
        findings:[{scene:"island19",withheld:"i22",original:["i22","i23"],absent:[],live:["i22"],deleted:[],
          absent_extras:[],deleted_extras:[],orderChange:true,afterChange:false}]});
      expect(new Set(find("island25").packed_sources)).toEqual(new Set(["i23","i31","i32"]));
      expect(find("island35").packed_sources).toContain("i45");
      expect(new Set(find("island44").packed_sources)).toEqual(new Set(["i15","i56","i57"]));
      expect(find("island58").packed_sources).toEqual(["i72"]);
    } else {
      expect(find("The people in the wings").packed_sources).toEqual(["k44"]);
      expect(find("Paper or pixels").packed_sources).toEqual(["k62"]);
      expect(find("Paper or pixels").turn_instructions).toContain("recorded reason");
      expect(new Set(find("A two-line introduction").packed_sources)).toEqual(new Set(["k01","k10"]));
    }
  },45_000);
}
