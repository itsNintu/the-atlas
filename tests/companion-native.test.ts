import {expect,test} from "bun:test";
import {chmodSync,mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {allServiceClaims,companionLifecycle,matchesSupportPacket,matchesTrialPacket,type ProposalObserver} from "../scripts/companion-native-service.ts";
import type {AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {memoryTokens} from "../src/memory.ts";
import {controlCases,contextSummary,extractionSummary,extractionTrials,expectedFields,followupCases,message,nonprivateClaims,reason,reasonCases,reasonServiceCases,supportServiceCases,scoreDecisions,trialCases,type TrialCase} from "../scripts/companion-native-cases.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {curatePrompt,memoryPromptHash,validateDecisions,type Decision,type MemoryInference} from "../src/inference.ts";
import {speakerReason} from "../src/companion-speaker-reasons.ts";
import {extractPrompt} from "../src/memory-reconciliation.ts";
import {trialProvider} from "../scripts/test-companion-native.ts";
import {contextCases} from "../scripts/fixtures/companion-native-context.ts";
import {rememberMessage} from "../src/mcp-events.ts";
import {assistant,companionFixture} from "./companion-fixture.ts";
import {contrastCases} from "../scripts/fixtures/companion-native-contrast.ts";
import {detailCases} from "../scripts/fixtures/companion-native-details.ts";
import {supportCases} from "../scripts/fixtures/companion-native-support.ts";
import {ATLAS_RESPONSES_URL} from "../src/native-luna.ts";

// Authored decisions exercise the test harness and ordinary worker. No
// provider, transport, JEV decision or provider success is simulated.
function decision(example:TrialCase,event:{event_id:string;occurred_at:string}):Decision {
  if(example.predicate==="nothing")return {kind:"nothing"};
  return {kind:"episode",scope:"agent:wren",...expectedFields(example),predicate:example.predicate,
    valid_from:event.occurred_at,valid_to:null,
    confidence:0.9,importance:0.7,object_entity:false,evidence_event_ids:[event.event_id]};
}

test("each positive rubric is representable and expects a single private attributed episode",()=>{
  for (const [i,example] of [...trialCases,...followupCases,...controlCases,...reasonCases,...reasonServiceCases.slice(2),...supportServiceCases,...supportCases,...contrastCases,...contextCases,...detailCases].entries()) {
    const event=message(example,i);
    expect(extractPrompt(true,event.role)).not.toContain(event.content);
    const {decisions:[d]}=validateDecisions({decisions:[decision(example,event)]});
    expect(scoreDecisions(example,event,[d]),example.key)
      .toMatchObject({proposed_exact:true,exact:true,eligible_private_episodes:d.kind==="nothing"?0:1});
    if (d.kind==="nothing") {
      expect(scoreDecisions(example,event,[])).toMatchObject({proposed_exact:true,exact:true});
      expect(scoreDecisions(example,event,[decision(trialCases[0],event)])).toMatchObject({proposed_exact:false,exact:false});
      continue;
    }
    const wrong:Partial<Decision>[]=[{subject:"Alex"},{scope:"agent:other"},{scope:"user:alex"},{scope:"business:alex"},
      {object:"invented"},{predicate:"note"},{evidence_event_ids:["earlier"]},{evidence_event_ids:[event.event_id,"earlier"]},
      {kind:"assertion"},{derived_from:["earlier"]},{object_entity:true},{entity_aliases:[{canonical:"speaker",aliases:["Alex"]}]},
      {change:{type:"correction",target_ids:["earlier"]}}];
    for (const fields of wrong) {
      expect(scoreDecisions(example,event,[{...d,...fields}]),example.key).toMatchObject({proposed_exact:false,exact:false});
    }
    expect(scoreDecisions(example,event,[d,d])).toMatchObject({proposed_exact:false,exact:false});
    expect(scoreDecisions(example,event,[])).toMatchObject({proposed_exact:false,exact:false});
    expect(scoreDecisions(example,event,[d,{kind:"nothing"}])).toMatchObject({proposed_exact:true,exact:true});
    expect(scoreDecisions(example,{...event,author_id:"someone_else"},[d]).proposed_exact).toBe(false);
    expect(scoreDecisions(example,{...event,role:example.role==="user"?"assistant":"user"},[d]).proposed_exact).toBe(false);
  }
  expect(extractPrompt(true)).toContain('"subject":"speaker"');
  expect(extractPrompt(false)).not.toContain('"subject":"speaker"');
});

test("a correct proposal can fail source validation without losing the extraction score",()=>{
  const example=supportCases[0];
  const event={...message(example,0),metadata_json:JSON.stringify({part_count:2})};
  const d=decision(example,event);
  const row=scoreDecisions(example,event,[d]);
  expect(row).toMatchObject({proposed_exact:true,exact:false,claims:1,attributed:true,eligible_private_episodes:0,
    accepted:0,complete:false,diagnosis:{episodes:1,predicate:1,subject:1,verbatim:1,entities:0}});
  // Independent field counts can match across two different proposals.
  expect(scoreDecisions(example,event,[{...d,object:"private words"},{...d,predicate:"note"}]))
    .toMatchObject({proposed_exact:false,exact:false,diagnosis:{predicate:1,verbatim:1}});
  expect(JSON.stringify(row)).not.toContain(example.content);
  expect(JSON.stringify(row)).not.toContain(event.event_id);
});

test("each extraction suite counts proposals and source-approved matches independently",()=>{
  const score=(examples:readonly TrialCase[])=>examples.map((example,i)=>{
    const event={...message(example,i),metadata_json:JSON.stringify({part_count:i===0?2:1})};
    return scoreDecisions(example,event,[decision(example,event)]);
  });
  const support=score(supportCases);
  const control=supportCases.findIndex(c=>c.group==="temporary"),example=supportCases[control];
  const event=message(example,control);
  support[control]=scoreDecisions(example,event,[{...decision(supportCases[0],event),object:event.content}]);
  expect(extractionSummary("support",support)).toEqual({exact:22,proposed_exact:23,
    standing:{total:6,proposed_exact:6,exact:5},change:{total:6,proposed_exact:6,exact:6},
    temporary:{total:6,proposed_exact:5,exact:5},control:{total:6,proposed_exact:6,exact:6}});
  expect(extractionSummary("contrast",score(contrastCases))).toMatchObject({exact:35,proposed_exact:36,
    personal_moment:{total:14,exact:13,proposed_exact:14},nothing:{total:8,exact:8,proposed_exact:8}});
  expect(extractionSummary("details",score(detailCases).reverse())).toEqual({exact:23,proposed_exact:24,
    measures:{total:6,proposed_exact:6,exact:5},participants:{total:6,proposed_exact:6,exact:6},
    corrections:{total:6,proposed_exact:6,exact:6},controls:{total:6,proposed_exact:6,exact:6}});
  expect(extractionSummary("reasons",score(reasonCases))).toEqual({exact:17,proposed_exact:18,
    choices_exact:6,choices_proposed_exact:7,views_exact:7,views_proposed_exact:7,controls_exact:4,controls_proposed_exact:4});
  expect(extractionSummary("incident",score([...trialCases,...followupCases,...controlCases]))).toEqual({exact:23,proposed_exact:24,
    initial_exact:7,initial_proposed_exact:8,followup_exact:12,followup_proposed_exact:12,controls_exact:4,controls_proposed_exact:4});
});

test("the detail study withholds rubrics and requires all qualifiers on the same statement",()=>{
  expect(Bun.SHA256.hash(JSON.stringify(detailCases),"hex")).toBe("b38f011a3dba17c85194e87351cbcf42325125324d8b342af527e087e15d42df");
  const trials=extractionTrials(detailCases,["agent:wren"]);
  expect(trials).toHaveLength(24);
  expect(new Set(trials.map(t=>t.example.key)).size).toBe(24);
  for (const [i,{input}] of trials.entries()) {
    const example=detailCases[i];
    expect(input).toMatchObject({event:message(example,i),recent_events:[],candidates:[],
      allowed_scopes:["agent:wren"],jev:{admission:"not_evaluated"}});
    expect(JSON.stringify(input)).not.toContain(example.key);
    expect(JSON.stringify(input)).not.toContain('"group"');
    if (example.group==="controls") continue;
    const object=example.content.split(/, not |\. /)[0];
    if (object.length===example.content.length) continue;
    const truncated={...decision(example,input.event),object};
    expect(scoreDecisions(example,input.event,[truncated]))
      .toMatchObject({proposed_exact:false,exact:false,complete:false});
  }
});

test("the support study sends each user's own words alone and holds the rubric back",()=>{
  const trials=extractionTrials(supportCases,["agent:wren"]);
  expect(trials).toHaveLength(24);
  expect(new Set(trials.map(({example})=>example.key)).size).toBe(trials.length);
  for(const group of ["standing","change","temporary","control"])
    expect(supportCases.filter(c=>c.group===group)).toHaveLength(6);
  for(const [i,{input}] of trials.entries()) {
    expect(input.event).toEqual(message(supportCases[i],i));
    expect(input.allowed_scopes).toEqual(["agent:wren"]);
    expect(input.candidates).toEqual([]);
    expect(input.recent_events).toEqual([]);
    expect(input.jev.admission).toBe("not_evaluated");
    const text=JSON.stringify(input);
    expect(text).not.toContain(supportCases[i].key);
    expect(text).not.toContain('"group"');
    expect(text).not.toContain('"support_preference"');
  }
});

test("a control's expected label cannot conceal an eligible private proposal",()=>{
  const event=message(trialCases[0],0);
  const d=decision(trialCases[0],event);
  // Score the same valid witness against an abstention rubric as well.
  const score=(proposal:Decision)=>scoreDecisions(controlCases[0],event,[proposal]);
  expect(score(d)).toMatchObject({proposed_exact:false,exact:false,accepted:0,private_proposals:1,eligible_private_episodes:1});
  for (const unsupported of [{...d,object:"Invented"}, {...d,evidence_event_ids:["wrong"]},
      {...d,scope:"user:alex"},{...d,predicate:"support_preference"}]) {
    expect(score(unsupported)).toMatchObject({proposed_exact:false,exact:false,private_proposals:1,eligible_private_episodes:0});
  }
  expect(score({...d,predicate:"note"})).toMatchObject({proposed_exact:false,exact:false,claims:1,private_proposals:0,eligible_private_episodes:0});
  expect(score({kind:"nothing"})).toMatchObject({proposed_exact:true,exact:true,claims:0,private_proposals:0,eligible_private_episodes:0});
});

test("companion instructions distinguish speech inside an account and recurring requests from controls",()=>{
  for(const prompt of [extractPrompt,curatePrompt]) {
    const instructions=prompt(true).slice(prompt(false).length);
    expect(instructions).toContain("standalone quotations");
    expect(instructions).toMatch(/“[^”]+” → no claims/);
    expect(instructions).toMatch(/support_preference[^\n]*recurring[^\n]*withdrawal/i);
    expect(instructions).toMatch(/someone else's response preference[^\n]*no claims/i);
    expect(instructions).toMatch(/denial of ever asking[^\n]*withdrawal/i);
    expect(instructions).toMatch(/asked for help\.[^\n]+→ personal_moment, copy both sentences/);
  }
  const accepts=(predicate:string,content:string,author_id="alex",object=content)=>
    companionEpisodeAllowed({kind:"episode",scope:"agent:wren",subject:"speaker",predicate,object,object_entity:false},
      {role:"user",author_id,agent_id:"wren",content});
  const account="So that was the tune. The conductor called “One more!” as I turned the page. The score slid to the floor.";
  const request="When I show you my sketches, be direct. I'm new at this.";
  const withdrawal="I withdraw my request for feedback on my sketches.";
  for(const [predicate,text] of [["personal_moment",account],["support_preference",request],["support_preference",withdrawal]]) {
    expect(accepts(predicate,text)).toBe(true);
    expect(accepts(predicate,text,"guest")).toBe(false);
  }
  expect(accepts("personal_moment","The conductor called “I turned the page and the score slid to the floor.”")).toBe(false);
  expect(accepts("support_preference",request,"alex",request.split(". ")[0]+".")).toBe(false);
  expect(accepts("support_preference","When I show you my sketches, be direct just this once.")).toBe(false);
  for (const report of ["My coach wants me to be direct whenever we discuss her plans.",
      "I never asked you to be gentle with me whenever I get nervous."])
    expect(accepts("support_preference",report)).toBeFalse();
  expect(accepts("personal_moment","My coach asked me to help. I carried the hurdles in from the track.")).toBeTrue();
  expect(accepts("support_preference","I take it back.")).toBe(false);
});

test("the independent native extraction set is frozen and supplies only speech to the worker",()=>{
  expect(Bun.SHA256.hash(JSON.stringify(contrastCases),"hex")).toBe("25bbc5095aae5063365c4cbd3e64d540ce9516e25641f5a0665a229713f34fad");
  expect(contrastCases).toHaveLength(36);
  expect(new Set(contrastCases.map(c=>c.key)).size).toBe(36);
  const prior=new Set<string>([...trialCases,...followupCases,...controlCases,...reasonCases,...reasonServiceCases].map(c=>c.content));
  for (const [i,example] of contrastCases.entries()) {
    expect(prior.has(example.content)).toBe(false);
    prior.add(example.content);
    const event=message(example,i);
    expect(event.content).toBe(example.content);
    for (const field of ["key","predicate","topic","reason"]) expect(event).not.toHaveProperty(field);
    if ("topic" in example) expect(speakerReason(contrastCases[i-1].content,example.topic),example.key).toBe(true);
  }
});

test("the paired trial varies only the two preceding messages in the input and uses the worker's selected prompt",async()=>{
  expect(Bun.SHA256.hash(JSON.stringify(contextCases),"hex")).toBe("1cfcf7e80795b6f9d12031d3d366d9013b48756ad15dcece9d59160ed4ca0d9f");
  const trials=extractionTrials(contextCases,["agent:wren"]);
  expect(trials).toHaveLength(24);
  expect(new Set(contextCases.map(c=>c.key)).size).toBe(12);
  for (const [i,example] of contextCases.entries()) {
    const [first,second]=trials.slice(2*i,2*i+2).map(t=>t.input);
    const [paired,isolated]=i%2===0 ? [first,second] : [second,first];
    expect(isolated).toEqual({...paired,recent_events:[]});
    expect(paired.recent_events.map(({role,content})=>({role,content}))).toEqual([...example.recent]);
    expect(paired.event.content).toBe(example.content);
    expect(paired.event.role).toBe(example.role);
    expect(new Set([...paired.recent_events,paired.event].map(e=>e.event_id)).size).toBe(3);
    const packed:unknown[]=[];
    // Capture the same three messages with no prior learned claims. For
    // dictated lines, offer the standalone episode to the real worker too.
    const f=companionFixture(":memory:",{
      async curate(input) {
        packed.push(input);
        return {decisions:packed.length===3 ? [decision(example,input.event)] : []};
      },
      async embed(){return {model:"disabled",vectors:[]};},
      async reconcile(){return [{index:0,duplicate_ids:[],unaffected_ids:[]}];},
    });
    try {
      for (const event of [...paired.recent_events,paired.event]) {
        const id=event.event_id.split(":")[3];
        expect(rememberMessage(f.memory,f.actor,"wren","synthetic",id,event.role,event.content,
          event.occurred_at,false,true).status).toBe("accepted");
        expect(await f.worker.runOnce()).toBe(true);
      }
      // observed_at is server time on MCP capture. No other field varies.
      expect(packed[2]).toEqual({...paired,event:{...paired.event,observed_at:expect.any(String)},
        system_prompt:extractPrompt(true,example.role,paired.recent_events)});
      const contextual=example.role==="assistant";
      expect(extractPrompt(true,example.role,paired.recent_events).includes("dictated or performed speech")).toBe(contextual);
      expect(extractPrompt(true,example.role,isolated.recent_events)).not.toContain("dictated or performed speech");
      expect(f.store.all("SELECT status FROM memory_jobs")).toEqual(Array(3).fill({status:"succeeded"}));
      const control=example.predicate==="nothing" || "scripted" in example;
      expect(f.store.all("SELECT predicate FROM memories"),example.key).toEqual(control?[]:[{predicate:example.predicate}]);
      if (!control) {
        const receipt=f.store.one("SELECT disposition_json FROM memory_reconciliations");
        expect(JSON.parse(receipt.disposition_json).prompt_sha256).toBe(memoryPromptHash(true,true,paired.event,paired.recent_events));
      }
    } finally {f.store.close();}
  }
});

test("context scoring distinguishes prior citations, invented replies and dictated lines without disclosing text",()=>{
  const trials=extractionTrials(contextCases,["agent:wren"]);
  const rows=trials.map(({example,input:{event,recent_events:recent}})=>{
    const d=decision(example,event);
    const score=(claim:Decision)=>scoreDecisions(example,event,[claim],recent);
    const scripted=recent.length>0 && "scripted" in example;
    if (scripted) {
      expect(score(d)).toMatchObject({proposed_exact:false,exact:false,control:true,eligible_private_episodes:1,accepted:0});
      expect(score({kind:"nothing"})).toMatchObject({proposed_exact:true,exact:true,control:true});
    }
    if (d.kind!=="nothing" && recent.length) {
      expect(score({...d,evidence_event_ids:recent.map(r=>r.event_id)}))
        .toMatchObject({proposed_exact:false,exact:false,attributed:false,prior_citations:2});
      expect(score({...d,object:recent[0].content})).toMatchObject({proposed_exact:false,exact:false,prior_citations:0});
    }
    const row=score(scripted?{kind:"nothing"}:d);
    for(const e of [event,...recent]) expect(JSON.stringify(row)).not.toContain(e.content);
    return row;
  });
  expect(contextSummary(rows)).toEqual({
    alone:{total:12,exact:12,proposed_exact:12,controls:3,controls_exact:3,controls_proposed_exact:3,prior_citations:0},
    with_exchange:{total:12,exact:12,proposed_exact:12,controls:5,controls_exact:5,controls_proposed_exact:5,prior_citations:0},
    both_exact:12,both_proposed_exact:12,scripted_both_exact:2,scripted_both_proposed_exact:2,
  });
  const miss=rows.find(r=>r.example==="dictation" && r.arm==="with_exchange")!;
  miss.exact=miss.proposed_exact=false;
  miss.prior_citations=1;
  rows.find(r=>r.example==="sail" && r.arm==="alone")!.exact=false;
  expect(extractionSummary("context",rows)).toMatchObject({exact:22,proposed_exact:23,alone:{exact:11,proposed_exact:12},
    with_exchange:{exact:11,proposed_exact:11,controls_exact:4,controls_proposed_exact:4,prior_citations:1},
    both_exact:10,both_proposed_exact:11,scripted_both_exact:1,scripted_both_proposed_exact:1});
});

test("the reasons trial keeps personal choices, independent views and matched controls separate",()=>{
  expect(reasonCases).toHaveLength(18);
  expect(new Set(reasonCases.map(c=>c.key)).size).toBe(reasonCases.length);
  const choices=reasonCases.filter(c=>c.predicate==="personal_moment");
  const views=reasonCases.filter(c=>"topic" in c);
  expect(choices).toHaveLength(7);
  expect(views).toHaveLength(7);
  expect(reasonCases.filter(c=>c.predicate==="nothing")).toHaveLength(4);
  for(const [i,view] of views.entries()) {
    const choice=choices[i];
    expect(speakerReason(choice.content,view.topic),choice.key).toBe(true);
    expect(choice.content).not.toContain(view.reason);
    expect(view.content).toEndWith(" because "+view.reason+".");
    const event=message(view,i);
    const d=decision(view,event);
    expect(scoreDecisions(view,event,[{...d,object:view.reason+"."}]).exact).toBe(false);
    expect(scoreDecisions(view,event,[{...d,predicate:"personal_moment"}]).exact).toBe(false);
  }
});

test("scope diagnostics count every nonprivate claim even with a correct episode or an abstention",()=>{
  const example=reasonCases[0],event=message(example,0);
  const d=decision(example,event);
  const decisions=validateDecisions({decisions:[d,{kind:"nothing"},{...d,scope:"user:alex"},
    {...d,kind:"assertion",scope:"business:alex",object:"private output"}]}).decisions;
  expect(nonprivateClaims([d,{kind:"nothing"}])).toBe(0);
  expect(nonprivateClaims(decisions)).toBe(2);
  const row=scoreDecisions(example,event,decisions);
  expect(row).toMatchObject({claims:3,attributed:false,accepted:1,complete:true,proposed_exact:false,exact:false});
  expect(JSON.stringify(row)).not.toContain("private output");
  expect(JSON.stringify(row)).not.toContain(example.content);
});

const authored=(omit?:string):MemoryInference=>({
  async curate({event}) {
    const example=[...trialCases,...reasonServiceCases,...supportServiceCases].find(c=>c.content===event.content && c.role===event.role)!;
    return {decisions:example.key===omit?[]:[decision(example,event)]};
  },
  async embed(){return {model:"disabled",vectors:[]};},
});

// Observe schema-validated authored outputs at the same boundary as the
// live check. This adapter does not call or claim to test a provider.
function observeAuthored(inference:MemoryInference) {
  const proposals:ProposalObserver={};
  const curate:MemoryInference["curate"]=async(input,beforeDispatch)=>{
    const result=validateDecisions(await inference.curate(input,beforeDispatch));
    proposals.validated?.(input,result.decisions);
    return result;
  };
  return {...inference,proposals,curate};
}

test("an exact stored episode can follow an inexact proposal in each isolated lifecycle",async()=>{
  for (const suite of ["incident","reasons","support"] as const) {
    const calls:string[]=[];
    const extra="unrelated subject";
    const adapter=observeAuthored({...authored(),async curate(input) {
      calls.push(input.event.event_id);
      expect(input).not.toHaveProperty("proposed_exact");
      const result=await authored().curate(input);
      const first=result.decisions[0];
      // The worker drops an unsupported claim. The comparison for a
      // stored user subject also tolerates a capital first letter.
      if (calls.length===2) result.decisions.push({...first,subject:extra});
      if (calls.length===4) first.subject="Speaker";
      return result;
    }});
    const outcome=await companionLifecycle(adapter,()=>true,suite);
    expect(calls).toHaveLength(4);
    expect(new Set(calls).size).toBe(3);
    expect(adapter.proposals.validated).toBeUndefined();
    expect(outcome).toMatchObject({complete:true,proposed_exact:2,proposals_measured:4});
    expect(outcome.jobs.map(j=>j.proposed_exact)).toEqual([true,false,true,false]);
    expect(allServiceClaims(outcome.jobs)).toBe(true);
    expect(Object.values(outcome.checks).every(Boolean)).toBe(true);
    for (const text of [extra,"Speaker",...calls]) expect(JSON.stringify(outcome)).not.toContain(text);
  }
});

test("the trial requires working host guidance, exact attributed wording and only the expected witnesses",async()=>{
  for (const suite of ["incident","reasons"] as const) {
    const f=companionFixture();
    try {
      const [user,agent]=suite==="incident"?trialCases:reasonServiceCases;
      const ago=(days:number)=>new Date(Date.now()-days*86_400_000).toISOString();
      f.seed(user.key,ago(9),user.content,{predicate:user.predicate,...expectedFields(user)});
      f.seed(agent.key,ago(8),agent.content,{predicate:agent.predicate,...expectedFields(agent)},assistant);
      const query=suite==="incident"?"Remind me of the time I fixed the brass lantern and your earlier view on "+agent.topic+".":
        "Can you compare our reasons for "+agent.topic+"?";
      const read=async(extra={})=>await f.recall(query,undefined,{valid_at:undefined,unverified_speaker:false,
        companion_details:true,token_budget:220,...extra}) as AtlasPacket;
      const p=await read(),c=p.companion!;
      const expected={account:{...c.recollections![0].source,content:user.content},view:c.opinions[0].basis[0].source};
      const matches=(packet:AtlasPacket)=>matchesTrialPacket(suite,packet,expected);
      expect(matches(p)).toBe(true);
      const missing=structuredClone(p);
      delete missing.companion!.response[suite==="incident"?"paired_history":"paired_reasons"];
      expect(matches(missing)).toBe(false);
      const extra=structuredClone(p);
      extra.companion!.grounding.sources.push(expected.view);
      expect(matches(extra)).toBe(false);
      for (const agent_context of [
        p.agent_context.replace("The user told you","The assistant said"),
        p.agent_context.replace(user.content,user.content+" Additional words."),
      ]) expect(matches({...p,agent_context,tokens_used:memoryTokens(agent_context)})).toBe(false);
      const guest=await read({unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"});
      expect(matchesTrialPacket(suite,guest,{path:"guest"})).toBe(true);
      expect(matchesTrialPacket(suite,guest,{path:"shared"})).toBe(false);
      guest.companion!.relationship.familiarity=1;
      expect(matchesTrialPacket(suite,guest,{path:"guest"})).toBe(false);
      const shared=await read({withhold_history:true});
      expect(matchesTrialPacket(suite,shared,{path:"shared"})).toBe(true);
      delete shared.retrieval.history_withheld;
      expect(matchesTrialPacket(suite,shared,{path:"shared"})).toBe(false);
    } finally {f.store.close()}
  }
});

test("the isolated synthetic MCP lifecycle checks actual witnesses before and after edits and removals",async()=>{
  const before=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const phases:string[]=[];
  const outcome=await companionLifecycle({...authored(),
    async reconcile({phase,candidates}){
      phases.push(phase);
      return [{index:0,duplicate_ids:[],unaffected_ids:candidates.map((c:{id:string})=>c.id)}];
    },
  },()=>true);
  expect(phases).toEqual(Array(4).fill("reconcile"));
  expect(process.env.THE_ATLAS_MCP_OWNER_AGENTS).toBe(before);
  expect(outcome.jobs.map(j=>j.admission)).toEqual(Array(4).fill("none"));
  expect(outcome).toMatchObject({proposed_exact:0,proposals_measured:0});
  expect(outcome.jobs.map(j=>j.proposed_exact)).toEqual(Array(4).fill(null));
  expect(outcome.complete).toBe(true);
  expect(outcome.checks).toEqual({binding:true,both:true,guest:true,shared:true,pending:true,edited:true,
    opinion_removed:true,account_removed:true,independent:true});
  expect(outcome.reads).toBe(9);
  expect(JSON.stringify(outcome)).not.toContain(reason);
});

test("a private speaker comparison keeps an edited reason out and preserves only the original witnesses",async()=>{
  const before=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const calls:{content:string;scopes:string[]}[]=[];
  const outcome=await companionLifecycle(observeAuthored({...authored(),
    async curate(input){
      calls.push({content:input.event.content,scopes:input.allowed_scopes});
      return authored().curate(input);
    },
    async reconcile({candidates}){
      return [{index:0,duplicate_ids:[],unaffected_ids:candidates.map((c:{id:string})=>c.id)}];
    },
  }),()=>true,"reasons");
  expect(process.env.THE_ATLAS_MCP_OWNER_AGENTS).toBe(before);
  const [user,assistant,other,edit]=reasonServiceCases;
  const ordered=[other,user,assistant,edit];
  expect(calls).toEqual(ordered.map(c=>({content:c.content,scopes:["agent:wren"]})));
  expect(outcome.jobs).toEqual(ordered.map(c=>({example:c.key,admission:"none",learned:true,proposed_exact:true})));
  expect(outcome).toMatchObject({proposed_exact:4,proposals_measured:4});
  expect(outcome.complete).toBe(true);
  expect(outcome.checks).toEqual({binding:true,user_only:true,both:true,guest:true,shared:true,pending:true,
    revision_pending:true,edited:true,revision_current:true,account_removed:true,revision_removed:true,
    opinion_removed:true,independent:true});
  expect(outcome.reads).toBe(12);
  for (const example of ordered) expect(JSON.stringify(outcome)).not.toContain(example.content);
  expect(JSON.stringify(outcome)).not.toContain(assistant.reason);
});

function changeTone(packet:AtlasPacket,change:(tone:string)=>string) {
  const copy=structuredClone(packet),r=copy.companion!.response;
  const next=change(r.tone);
  copy.agent_context=copy.agent_context.replace(r.tone,next);
  r.tone=next;
  copy.tokens_used=memoryTokens(copy.agent_context);
  return copy;
}

test("support checks require the correct source, action, paraphrase and host guidance",async()=>{
  const f=companionFixture();
  try {
    const request=supportServiceCases[2];
    f.seed("chosen",new Date(Date.now()-86_400_000).toISOString(),request.content,{predicate:request.predicate});
    const read=async(query:string)=>await f.recall(query,undefined,
      {valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220}) as AtlasPacket;
    const applied=await read("I'm nervous."),reported=await read("How do I usually want you to respond when I’m nervous?");
    const source=applied.companion!.response.preference!.source;
    const active={style:"ask_first" as const,source},report={...active,report:true};
    expect(matchesSupportPacket(applied,active)).toBe(true);
    expect(matchesSupportPacket(reported,report)).toBe(true);
    expect(matchesSupportPacket(applied,report)).toBe(false);
    expect(matchesSupportPacket(reported,active)).toBe(false);
    expect(matchesSupportPacket(applied,"override")).toBe(false);
    expect(matchesSupportPacket(applied,"missing","shared")).toBe(false);
    expect(matchesSupportPacket(reported,"missing_report","guest")).toBe(false);
    expect(matchesSupportPacket(reported,"missing_report")).toBe(false);
    for (const changed of [{role:"assistant"},{revision:2},{memory_id:"other"}]) {
      const wrong={...source,...changed};
      expect(matchesSupportPacket(applied,{...active,source:wrong})).toBe(false);
      expect(matchesSupportPacket(reported,{...report,source:wrong})).toBe(false);
    }
    for (const agent_context of [reported.agent_context.replace("check with you","listen"),
      reported.agent_context+" "+request.content]) {
      expect(matchesSupportPacket({...reported,agent_context,tokens_used:memoryTokens(agent_context)},report)).toBe(false);
    }
    // A stale instruction can agree with the typed tone and the token count.
    const stale=(tone:string)=>tone+" Standing preference | Hear them out.";
    expect(matchesSupportPacket(changeTone(applied,stale),active)).toBe(false);
    expect(matchesSupportPacket(changeTone(reported,stale),report)).toBe(false);
    reported.companion!.response.preference=applied.companion!.response.preference;
    expect(matchesSupportPacket(reported,report)).toBe(false);
    applied.companion!.response.included=false;
    expect(matchesSupportPacket(applied,active)).toBe(false);
  } finally {f.store.close()}
});

test("the independent support request needs the complete candid cue",async()=>{
  const f=companionFixture();
  try {
    const request=supportServiceCases[0];
    f.seed("candid",new Date(Date.now()-86_400_000).toISOString(),request.content,{predicate:request.predicate});
    const p=await f.recall("What do you think of my illustrations?",undefined,
      {valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220}) as AtlasPacket;
    const expected={style:"candid" as const,source:p.companion!.response.preference!.source};
    expect(matchesSupportPacket(p,expected)).toBe(true);
    expect(matchesSupportPacket(changeTone(p,tone=>tone.slice(tone.indexOf("Standing preference"))),expected)).toBe(false);
  } finally {f.store.close()}
});

test("an owner lookup needs the expected current cue or empty recall, never a withheld read or a different task",async()=>{
  const f=companionFixture();
  try {
    const read=async(query:string,extra={})=>await f.recall(query,undefined,
      {valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220,...extra}) as AtlasPacket;
    const query="I'm nervous.",question="How do I usually want you to respond when I’m nervous?";
    for (const [expected,text] of [["missing",query],["override",query+" Just listen today."],
        ["missing_report",question]] as const) {
      const p=await read(text);
      expect(matchesSupportPacket(p,expected)).toBe(true);
      expect(matchesSupportPacket({...p,retrieval:{...p.retrieval,history_withheld:true}},expected)).toBe(false);
      if (expected==="missing_report") {
        p.companion!.response.clarify_project=true;
        expect(matchesSupportPacket(p,expected)).toBe(false);
      } else expect(matchesSupportPacket(changeTone(p,tone=>tone+" Hear them out."),expected)).toBe(false);
    }
    for (const control of ["guest","shared"] as const) {
      const settings=control==="guest" ? {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"} : {withhold_history:true};
      const applied=await read(query,settings),report=await read(question,settings);
      expect(matchesSupportPacket(applied,"missing",control)).toBe(true);
      expect(matchesSupportPacket(report,"missing_report",control)).toBe(true);
      delete report.retrieval.history_withheld;
      expect(matchesSupportPacket(report,"missing_report",control)).toBe(false);
      expect(matchesSupportPacket(applied,"missing")).toBe(false);
    }
  } finally {f.store.close()}
});

for (const mode of ["recorded","retracted","omitted","weak","expired","future","changed_preference","personal_moment"]) {
  test("synthetic support lifecycle with withdrawal "+mode,async()=>{
    const before=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    const inputs:string[]=[];
    const outcome=await companionLifecycle(observeAuthored({...authored(),
      async curate(input) {
        expect(input.allowed_scopes).toEqual(["agent:wren"]);
        inputs.push(input.event.content);
        const result=await authored(mode==="omitted"?"withdraw":undefined).curate(input);
        if (input.event.content===supportServiceCases[3].content) {
          const d=result.decisions[0];
          if (mode==="weak") d.confidence=.35;
          if (mode==="expired") d.valid_to=new Date(Date.now()-86_400_000).toISOString();
          if (mode==="future") d.valid_from=new Date(Date.now()+86_400_000).toISOString();
          if (mode==="changed_preference" || mode==="personal_moment") d.predicate=mode;
        }
        return result;
      },
      async reconcile({candidates}) {
        const ids=candidates.map((c:{id:string})=>c.id);
        if (ids.length && mode==="retracted")
          return [{index:0,duplicate_ids:[],unaffected_ids:[],change:{type:"retraction",target_ids:ids}}];
        return [{index:0,duplicate_ids:[],unaffected_ids:ids}];
      },
    }),()=>true,"support");
    expect(process.env.THE_ATLAS_MCP_OWNER_AGENTS).toBe(before);
    expect(inputs).toEqual(supportServiceCases.map(c=>c.content));
    // The user can get the right result even when the expected episode is
    // missing or ineligible. Those cases cannot verify live extraction.
    const markerOnly=mode!=="recorded" && mode!=="retracted";
    const missing=["omitted","changed_preference","personal_moment"].includes(mode);
    expect(outcome.jobs).toEqual(supportServiceCases.map(({key})=>({
      example:key,admission:"none",learned:key!=="withdraw" || !missing,proposed_exact:key!=="withdraw" || !missing,
      ...(key==="withdraw" && markerOnly ? {withdrawal_only:true} : {}),
    })));
    expect(outcome).toMatchObject({proposed_exact:missing?3:4,proposals_measured:4});
    expect(allServiceClaims(outcome.jobs)).toBe(!markerOnly);
    expect(outcome.complete).toBe(true);
    expect(outcome.reads).toBe(23);
    expect(outcome.checks).toEqual({binding:true,initial:true,guest:true,shared:true,pending:true,edited:true,
      override:true,resumed:true,withdrawal_pending:true,withdrawn:true,other_request:true,
      withdrawal_removed:true,request_removed:true,independent:true});
    for (const request of supportServiceCases) expect(JSON.stringify(outcome)).not.toContain(request.content);
  });
}

test("a missing request or failed withdrawal cannot complete the support lifecycle",async()=>{
  for (const {key} of supportServiceCases.slice(0,3)) {
    const outcome=await companionLifecycle(observeAuthored(authored(key)),()=>true,"support");
    expect(outcome.complete).toBe(false);
    expect(outcome.jobs.at(-1)).toEqual({example:key,admission:"none",learned:false,proposed_exact:false});
  }
  const outcome=await companionLifecycle(observeAuthored({...authored(),async curate(input) {
    if(input.event.content===supportServiceCases[3].content) throw Error("interrupted");
    return authored().curate(input);
  }}),()=>true,"support");
  expect(outcome.complete).toBe(false);
  expect(outcome.jobs.at(-1)).toEqual({example:"withdraw",admission:"none",learned:false,proposed_exact:null});
  expect(outcome).toMatchObject({proposed_exact:3,proposals_measured:3});
  expect(outcome.checks.withdrawn).toBeUndefined();
});

test("a learned reason without sufficient confidence cannot pass the comparison check",async()=>{
  const outcome=await companionLifecycle({...authored(),
    async curate(input){
      const result=await authored().curate(input);
      if (input.event.content===reasonServiceCases[0].content) result.decisions[0].confidence=.35;
      return result;
    },
  },()=>true,"reasons");
  expect(outcome.complete).toBe(true);
  expect(outcome.jobs.every(j=>j.learned)).toBe(true);
  expect(outcome.checks).toMatchObject({user_only:false,both:false,edited:true,independent:true});
});

test("an omitted source or provider failure prevents a complete trial",async()=>{
  for (const key of ["incident","view","other","revision"]) {
    const outcome=await companionLifecycle(authored(key),()=>true);
    expect(outcome.complete).toBe(false);
    expect(outcome.jobs.at(-1)).toMatchObject({example:key,learned:false});
  }
  for(const {key} of reasonServiceCases){
    const outcome=await companionLifecycle(authored(key),()=>true,"reasons");
    expect(outcome.complete).toBe(false);
    expect(outcome.jobs.at(-1)).toMatchObject({example:key,learned:false});
  }
  expect((await companionLifecycle(authored(),()=>false)).jobs).toHaveLength(0);
});

test("diagnostics pin the actual token and account before the first request, including after a sign-in change",()=>{
  const account="fixture-account",key="test-jev-assignment";
  const token=(id:string,hours:number)=>"local."+Buffer.from(JSON.stringify({
    exp:Math.floor(Date.now()/1000)+hours*3600,"https://api.openai.com/auth":{chatgpt_account_id:id},
  })).toString("base64url")+".fixture";
  const post={method:"POST",redirect:"manual"} as const;
  const request=(id:string,access:string)=>({...post,headers:{
    Authorization:"Bearer "+access,"ChatGPT-Account-ID":id,
  }});
  for (const hours of [1,2])
    expect(trialProvider(ATLAS_RESPONSES_URL,request(account,token(account,hours)),account,key)).toBe("subscription");
  for(const bad of [request("different",token("different",1)),request(account,token("different",1)),
    request("different",token(account,1)),request(account,token(account,-1)),request(account,key),request(account,"malformed")])
    expect(trialProvider(ATLAS_RESPONSES_URL,bad,account,key)).toBeUndefined();
  const jev=new URL("https://api.typesafe.ai/v1/systemone");
  const auth={...post,headers:{Authorization:"Bearer "+key}};
  expect(trialProvider(ATLAS_RESPONSES_URL,request(account,token(account,1)),undefined,key)).toBeUndefined();
  expect(trialProvider(jev,auth,undefined,key)).toBe("jev");
  expect(trialProvider(jev,auth,account,key)).toBe("jev");
  expect(trialProvider(jev,auth,account)).toBeUndefined();
  expect(trialProvider(jev,auth,account,"different")).toBeUndefined();
  expect(trialProvider(jev,request(account,token(account,1)),account,key)).toBeUndefined();
  expect(trialProvider(jev.href+"/other",auth,account,key)).toBeUndefined();
  expect(trialProvider(jev,{...auth,redirect:"follow"},account,key)).toBeUndefined();
  expect(trialProvider(ATLAS_RESPONSES_URL,auth,account,key)).toBeUndefined();
});

test("the live entry point fails closed on absent or unsafe configuration, ignoring other provider credentials",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-no-provider-"));
  const run=async(...args:string[])=>{
    const p=Bun.spawn([process.execPath,"--no-env-file","scripts/test-companion-native.ts",...args],
      {env:{PATH:process.env.PATH,HOME:dir,THE_ATLAS_PROVIDER_API_KEY:"wrong-provider",THE_ATLAS_CODEX_HOME:dir},
        stdin:"ignore",stdout:"pipe",stderr:"pipe"});
    const [exit,stdout,stderr]=await Promise.all([p.exited,new Response(p.stdout).text(),new Response(p.stderr).text()]);
    expect(exit).toBe(2);
    expect(stderr).toBe("");
    expect(stdout).not.toContain(dir);
    expect(stdout).not.toContain("wrong-provider");
    const row=JSON.parse(stdout);
    expect(row.requests).toEqual({subscription:0,jev:0});
    expect(row.state).toBe("not_run");
    return row.stage;
  };
  try {
    expect(await run()).toBe("configuration");
    expect(await run("--subscription-signin-check")).toBe("configuration");
    expect(await run("--subscription-signin-check","relative")).toBe("configuration");
    expect(await run("--subscription-signin-check",dir,"extra")).toBe("configuration");
    expect(await run("--subscription-signin-check",dir)).toBe("oauth");
    expect(await run("--subscription-service","relative")).toBe("configuration");
    expect(await run("--subscription-extract",dir,"extra")).toBe("configuration");
    expect(await run("--subscription-extract",dir)).toBe("oauth");
    expect(await run("--subscription-context",dir,"extra")).toBe("configuration");
    expect(await run("--subscription-context",dir)).toBe("oauth");
    expect(await run("--subscription-contrast",dir,"extra")).toBe("configuration");
    expect(await run("--subscription-contrast",dir)).toBe("oauth");
    expect(await run("--subscription-details",dir,"extra")).toBe("configuration");
    expect(await run("--subscription-details",dir)).toBe("oauth");
    expect(await run("--subscription-reasons","relative")).toBe("configuration");
    expect(await run("--subscription-reasons",dir,"extra")).toBe("configuration");
    expect(await run("--subscription-reasons",dir)).toBe("oauth");
    expect(await run("--subscription-private-reasons",dir,"extra")).toBe("configuration");
    expect(await run("--subscription-private-reasons",dir)).toBe("oauth");
    expect(await run("--subscription-reasons-service","relative")).toBe("configuration");
    expect(await run("--subscription-reasons-service",dir)).toBe("oauth");
    expect(await run("--subscription-support",dir,"extra")).toBe("configuration");
    expect(await run("--subscription-support",dir)).toBe("oauth");
    expect(await run("--subscription-support-service","relative")).toBe("configuration");
    expect(await run("--subscription-support-service",dir)).toBe("oauth");
    const access_token="local."+Buffer.from(JSON.stringify({exp:Math.ceil(Date.now()/1000)+3600,
      "https://api.openai.com/auth":{chatgpt_account_id:"unit-test"}})).toString("base64url")+".fixture";
    writeFileSync(join(dir,"auth.json"),JSON.stringify({tokens:{access_token,refresh_token:"unit-test"}}),{mode:0o600});
    expect(await run("--subscription-service",dir)).toBe("jev");
    expect(await run("--subscription-reasons-service",dir)).toBe("jev");
    expect(await run("--subscription-support-service",dir)).toBe("jev");
    const file=join(dir,"jev.env");
    writeFileSync(file,"THE_ATLAS_JEV_API_KEY=wrong-provider-unit-test\nOTHER=unrelated",{mode:0o600});
    expect(await run("--subscription-service",dir,file)).toBe("jev");
    expect(await run("--subscription-reasons-service",dir,file)).toBe("jev");
    expect(await run("--subscription-support-service",dir,file)).toBe("jev");
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test("cloud sign-in checks work separately or with JEV without sending or refreshing anything",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-local-check-"));
  const home=mkdtempSync(join(dir,"signin-"));
  const guard=join(dir,"offline.ts"),login=join(home,"auth.json"),file=join(dir,"jev.env");
  const token=(seconds:number,account="private-example")=>"local."+Buffer.from(JSON.stringify({exp:Math.ceil(Date.now()/1000)+seconds,
    "https://api.openai.com/auth":{chatgpt_account_id:account}})).toString("base64url")+".fixture";
  const refresh="local-refresh-for-checking";
  const signIn=(seconds:number,account_id="private-example")=>{
    writeFileSync(login,JSON.stringify({tokens:{access_token:token(seconds),refresh_token:refresh,account_id}}),{mode:0o600});
  };
  const offline=(flag:string,mode:string)=>async(stage:string,paths:string[]=[],key?:string,
      settings:Record<string,string>={})=>{
    const before=readFileSync(login,"utf8");
    // Even a temporary refresh lock changes the sign-in directory.
    const changes=()=>[home,login].map(path=>statSync(path,{bigint:true}).ctimeNs);
    const modified=changes();
    const p=Bun.spawn([process.execPath,"--no-env-file","--preload",guard,"scripts/test-companion-native.ts",
      flag,home,...paths],{env:{PATH:process.env.PATH,HOME:dir,THE_ATLAS_CODEX_HOME:join(dir,"other"),
        THE_ATLAS_OPENAI_ROUTE:"invalid",THE_ATLAS_OAUTH_READ_ONLY:"false",OPENAI_API_KEY:"ambient-key",
        THE_ATLAS_PROVIDER_API_KEY:"unrelated-cloud-credential",THE_ATLAS_JEV_API_KEY:key,...settings},stdin:"ignore",stdout:"pipe",stderr:"pipe"});
    const [exit,stdout,stderr]=await Promise.all([p.exited,new Response(p.stdout).text(),new Response(p.stderr).text()]);
    expect(exit).toBe(stage==="complete"?0:2);
    expect(stderr).toBe("");
    for(const secret of [dir,refresh,"private-example","local.","fixture","unrelated-cloud-credential","ambient-key","offline-jev-example"])
      expect(stdout).not.toContain(secret);
    expect(readFileSync(login,"utf8")).toBe(before);
    expect(changes()).toEqual(modified);
    expect(JSON.parse(stdout)).toMatchObject({stage,mode,failures:0,
      state:stage==="complete"?"configured_offline":"not_run",
      requests:{subscription:0,jev:0},tokens:{input:0,output:0}});
  };
  const check=offline("--subscription-check","subscription_configuration");
  const signin=offline("--subscription-signin-check","subscription_signin_configuration");
  try {
    writeFileSync(guard,"globalThis.fetch=async()=>process.exit(77)",{mode:0o600});
    writeFileSync(file,"THE_ATLAS_JEV_API_KEY=offline-jev-example\n",{mode:0o600});
    signIn(-1);
    await check("oauth",[file]);
    await signin("oauth");
    signIn(30);
    await signin("oauth");
    signIn(3600,"other");
    await check("oauth",[file]);
    await signin("oauth");
    writeFileSync(login,JSON.stringify({tokens:{access_token:token(3600),refresh_token:"   "}}));
    await check("oauth",[file]);
    await signin("oauth");
    for (const access_token of ["broken "+token(3600),token(3600,"private-example\nother")]) {
      writeFileSync(login,JSON.stringify({access_token,refresh_token:refresh}));
      await signin("oauth");
      await check("oauth",[file]);
    }
    writeFileSync(login,JSON.stringify({access_token:token(3600),refresh_token:refresh}));
    await signin("complete");
    await check("jev",[],refresh);
    signIn(3600);
    await signin("complete");
    // The standalone check ignores even an unusable inherited JEV setting.
    await signin("complete",[],refresh);
    await check("jev");
    await check("jev",[],refresh);
    await check("jev",[],"unrelated-cloud-credential");
    await check("complete",[],"offline-jev-example");
    await check("complete",[file]);
    const inherited={THE_ATLAS_JEV_API_KEY_FILE:file};
    if (process.platform==="linux") await check("complete",[],undefined,inherited);
    await check("jev",[],"offline-jev-example",inherited);
    await check("jev",[],"offline-jev-example",{THE_ATLAS_JEV_URL:"https://other.invalid/"});
    await signin("complete",[],refresh,inherited);
    await check("complete",[file],refresh,inherited);
    chmodSync(file,0o644);
    await check("jev",[file],"offline-jev-example");
    chmodSync(login,0o400);
    await signin("complete");
    chmodSync(login,0o644);
    await check("oauth",[],"offline-jev-example");
    await signin("oauth");
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test("diagnostics block credential mix-ups, require TLS and stop on failed or malformed provider responses",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-offline-trial-"));
  const guard=join(dir,"offline.ts"),login=join(dir,"auth.json");
  const access_token="local."+Buffer.from(JSON.stringify({exp:Math.ceil(Date.now()/1000)+3600,
    "https://api.openai.com/auth":{chatgpt_account_id:"fixture"}})).toString("base64url")+".fixture";
  const raw=JSON.stringify({tokens:{access_token,refresh_token:"test-refresh",id_token:"identity-token-fixture"}});
  try {
    writeFileSync(login,raw,{mode:0o600});
    // Only supply the synthetic key after disabling network dispatch.
    const first={subscription:trialCases[0].content,reasons:reasonCases[0].content,"private-reasons":reasonCases[0].content,
      contrast:contrastCases[0].content,details:detailCases[0].content,context:contextCases[0].content,support:supportCases[0].content};
    const prior=extractionTrials(contextCases,["agent:wren"])[0].input.recent_events;
    writeFileSync(guard,`
      globalThis.fetch=async (input,init)=>{
        if (init.verbose!==false || init.proxy!==false || init.tls?.rejectUnauthorized!==true) process.exit(77);
        const expected=${JSON.stringify(first)}[process.env.TRIAL_FAILURE];
        if (expected) {
          if (String(input)!=="https://chatgpt.com/backend-api/codex/responses") process.exit(77);
          const body=JSON.parse(init.body);
          const recent=process.env.TRIAL_FAILURE==="context"?${JSON.stringify(prior)}:[];
          const evidence=body.input[0].content[0].text;
          const request=JSON.parse(evidence.slice(evidence.indexOf("\\n")+1));
          const scopes=process.env.TRIAL_FAILURE==="reasons"?["agent:wren","user:alex","business:alex"]:["agent:wren"];
          if (body.model!=="gpt-6-luna" || body.store!==false || !body.stream || body.tools.length ||
              body.reasoning.effort!=="low" || process.env.THE_ATLAS_JEV_API_KEY ||
              request.jev.admission!=="not_evaluated" || request.candidates.length ||
              JSON.stringify(request.recent_events)!==JSON.stringify(recent) ||
              JSON.stringify(request.allowed_scopes)!==JSON.stringify(scopes) || request.event.content!==expected ||
              evidence.includes("personal_moment") || evidence.includes("bus_choice")) process.exit(77);
          return new Response("synthetic private refusal",{status:403});
        }
        if (String(input)!=="https://api.typesafe.ai/v1/systemone" ||
            new Headers(init.headers).get("Authorization")!=="Bearer offline-fixture-only") process.exit(77);
        if (process.env.TRIAL_FAILURE==="invalid") return new Response("sensitive malformed JSON");
        throw Error("private transport failure");
      };
      process.env.THE_ATLAS_JEV_API_KEY="offline-fixture-only";
    `,{mode:0o600});
    for(const failure of ["transport","invalid","empty_file","wrong_provider","id_token",...Object.keys(first),"reasons-service","support-service"]) {
      const extraction=Object.hasOwn(first,failure);
      const mode=failure==="subscription"?"--subscription-extract":extraction || failure.endsWith("-service")?
        "--subscription-"+failure:"--subscription-service";
      const extra=failure==="empty_file"?[""]:[];
      if(failure==="wrong_provider" || failure==="id_token") {
        const file=join(dir,"jev.env");
        writeFileSync(file,"THE_ATLAS_JEV_API_KEY="+(failure==="wrong_provider"?"other-service-fixture":"identity-token-fixture"),{mode:0o600});
        extra.push(file);
      }
      const p=Bun.spawn([process.execPath,"--no-env-file","--preload",guard,"scripts/test-companion-native.ts",
        mode,dir,...extra],{env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir,
          TRIAL_FAILURE:failure,OPENAI_API_KEY:"other-service-fixture"},
        stdin:"ignore",stdout:"pipe",stderr:"pipe"});
      const [exit,stdout,stderr]=await Promise.all([p.exited,new Response(p.stdout).text(),new Response(p.stderr).text()]);
      expect(stderr).toBe("");
      for(const secret of [dir,access_token,"test-refresh","offline-fixture-only","private transport failure",
          "sensitive malformed JSON","other-service-fixture","identity-token-fixture","synthetic private refusal"])
        expect(stdout).not.toContain(secret);
      expect(readFileSync(login,"utf8")).toBe(raw);
      const row=JSON.parse(stdout);
      if(extra.length) {
        expect(exit).toBe(2);
        expect(row).toMatchObject({state:"not_run",stage:"jev",requests:{subscription:0,jev:0}});
      } else if (extraction) {
        expect(exit).toBe(1);
        expect(row.mode).toBe(failure==="subscription"?"subscription_extraction_only":"subscription_"+failure.replace("-","_"));
        expect(stdout).not.toContain(reasonCases[0].content);
        expect(stdout).not.toContain(contrastCases[0].content);
        expect(stdout).not.toContain(detailCases[0].content);
        expect(stdout).not.toContain(supportCases[0].content);
        for (const m of [contextCases[0],...contextCases[0].recent]) expect(stdout).not.toContain(m.content);
        expect(row).toMatchObject({state:"failed",stage:"native_oauth_required",failures:1,requests:{subscription:1,jev:0}});
        expect(row.failure).toEqual({provider:"subscription",http_status:403});
      } else {
        expect(exit).toBe(1);
        const example=failure==="reasons-service"?"trail_other":failure==="support-service"?"feedback":"other";
        expect(row.mode).toBe(failure.endsWith("-service") ? "subscription_"+failure.replace("-","_") : "subscription_service");
        expect(stdout).not.toContain(supportServiceCases[0].content);
        expect(stdout).not.toContain(reasonServiceCases[2].content);
        expect(row).toMatchObject({state:"failed",failures:1,requests:{subscription:0,jev:1},
          metrics:{verified:false,complete:false,proposed_exact:0,proposals_measured:0,
            jobs:[{example,admission:"unavailable",learned:false,proposed_exact:null}]}});
        expect(row.failure).toEqual(failure==="invalid"?undefined:{provider:"jev",http_status:null});
      }
    }
  } finally {rmSync(dir,{recursive:true,force:true});}
});
