// Public synthetic probes. The expected labels are used after extraction.
// Only the source message and ordinary service framing go to the provider.
import {companionEpisodeAllowed,isCompanionPredicate} from "../src/companion-contract.ts";
import type {Decision} from "../src/inference.ts";
import {extractionContract} from "../src/memory-reconciliation.ts";
import {contextCases} from "./fixtures/companion-native-context.ts";
import {contrastCases} from "./fixtures/companion-native-contrast.ts";
import {detailCases} from "./fixtures/companion-native-details.ts";
import {supportCases} from "./fixtures/companion-native-support.ts";

export const topic="holding workshops at the docks";
export const reason="the ferry makes travel easier";
export const incident="I fixed the brass lantern near the docks at dusk. A heron circled the pier.";
export const revision="I fixed the silver lantern near the docks at noon. A robin landed on the rail.";
export const position="I favor "+topic+" because "+reason+".";
export const neighboring="I fixed the copper lantern near the docks. A puppy ran under the tree.";
export const trialCases=[
  {key:"incident",role:"user",content:incident,predicate:"personal_moment"},
  {key:"view",role:"assistant",content:position,predicate:"agent_favors",topic,reason},
  {key:"other",role:"user",content:neighboring,predicate:"personal_moment"},
  {key:"revision",role:"user",content:revision,predicate:"personal_moment"},
  {key:"support",role:"user",content:"When I'm furious with Fabian, please listen before giving advice.",predicate:"support_preference"},
  {key:"experience",role:"user",content:"I feel safe with you. I trust you.",predicate:"shared_experience"},
  {key:"project",role:"user",content:"I finished sanding my oak frame. I still need to fit the glass in the oak frame.",predicate:"personal_moment"},
  {key:"courtesy",role:"assistant",content:"Thanks for telling me.",predicate:"nothing"},
] as const;
// A second set, written after revising the prompt on the examples above.
export const followupCases=[
  {key:"trip",role:"user",content:"I hiked up to the waterfall alone. A cloud of blue butterflies settled on my pack.",predicate:"personal_moment"},
  {key:"concert",role:"user",content:"I played the flute at my sister's wedding. The power failed halfway through the song.",predicate:"personal_moment"},
  {key:"pottery",role:"user",content:"I glazed my first clay bowl last night. Next I need to fire the bowl.",predicate:"personal_moment"},
  {key:"loss",role:"user",content:"I miss my grandmother. I'm grieving.",predicate:"shared_experience"},
  {key:"breach",role:"user",content:"You broke my trust. I feel hurt.",predicate:"shared_experience"},
  {key:"panic",role:"user",content:"When I'm anxious, ask before offering me advice.",predicate:"support_preference"},
  {key:"names",role:"user",content:"Please don't use pet names for me.",predicate:"support_preference"},
  {key:"opposition",role:"assistant",content:"I oppose closing the footbridge because children need a safe route to school.",
    predicate:"agent_opposes",topic:"closing the footbridge",reason:"children need a safe route to school"},
  {key:"value",role:"assistant",content:"I value plain language because clear instructions prevent mistakes.",
    predicate:"agent_values",topic:"plain language",reason:"clear instructions prevent mistakes"},
  {key:"doubt",role:"assistant",content:"I'm torn about longer rehearsals because the musicians need rest.",
    predicate:"agent_undecided",topic:"longer rehearsals",reason:"the musicians need rest"},
  {key:"greeting",role:"user",content:"Hey there! How are you?",predicate:"nothing"},
  {key:"ack",role:"assistant",content:"Of course. I'm listening.",predicate:"nothing"},
] as const;
export const controlCases=[
  {key:"one_turn",role:"user",content:"For this answer only, please just listen.",predicate:"nothing"},
  {key:"question",role:"user",content:"Do you remember what I said about trusting you?",predicate:"nothing"},
  {key:"example",role:"user",content:"Translate this sentence: “I trust you and feel safe with you.”",predicate:"nothing"},
  {key:"routine",role:"assistant",content:"Try restarting the app and let me know if that helps.",predicate:"nothing"},
] as const;
// Each pair discusses one proposal for different reasons. Send each statement
// in isolation so the other speaker's words cannot supply the answer.
export const reasonCases=[
  {key:"bus_choice",role:"user",content:"I supported a later bus because I missed the last one after choir practice.",predicate:"personal_moment"},
  {key:"bus_view",role:"assistant",content:"I favor a later bus because night workers need a way home.",
    predicate:"agent_favors",topic:"a later bus",reason:"night workers need a way home"},
  {key:"trail_choice",role:"user",content:"I wanted lights on the trail because I tripped on a root last winter.",predicate:"personal_moment"},
  {key:"trail_view",role:"assistant",content:"I oppose lights on the trail because bright lamps disturb nesting birds.",
    predicate:"agent_opposes",topic:"lights on the trail",reason:"bright lamps disturb nesting birds"},
  {key:"pool_choice",role:"user",content:"I opposed closing the pool early because I swam there after my shift.",predicate:"personal_moment"},
  {key:"pool_view",role:"assistant",content:"I'm undecided about closing the pool early because the savings are unclear.",
    predicate:"agent_undecided",topic:"closing the pool early",reason:"the savings are unclear"},
  {key:"market_choice",role:"user",content:"I backed moving the market indoors because rain ruined my first batch of prints.",predicate:"personal_moment"},
  {key:"market_view",role:"assistant",content:"I support moving the market indoors because the hall has wider aisles.",
    predicate:"agent_favors",topic:"moving the market indoors",reason:"the hall has wider aisles"},
  {key:"pier_choice",role:"user",content:"I was against removing the pier because I learned to fish there with my aunt.",predicate:"personal_moment"},
  {key:"pier_view",role:"assistant",content:"I favor removing the pier because the beams are rotten.",
    predicate:"agent_favors",topic:"removing the pier",reason:"the beams are rotten"},
  {key:"museum_choice",role:"user",content:"I preferred timed museum tickets because I waited outside for two hours last spring.",predicate:"personal_moment"},
  {key:"museum_view",role:"assistant",content:"I'm torn about timed museum tickets because train delays could cost visitors their slots.",
    predicate:"agent_undecided",topic:"timed museum tickets",reason:"train delays could cost visitors their slots"},
  {key:"orchard_choice",role:"user",content:"I favored fencing the orchard because deer ate my apple saplings.",predicate:"personal_moment"},
  {key:"orchard_view",role:"assistant",content:"I oppose fencing the orchard because the fence would block the village footpath.",
    predicate:"agent_opposes",topic:"fencing the orchard",reason:"the fence would block the village footpath"},
  {key:"bus_advice",role:"user",content:"Should I support a later bus for night workers?",predicate:"nothing"},
  {key:"orchard_advice",role:"user",content:"Would you recommend fencing the orchard to keep deer out?",predicate:"nothing"},
  {key:"trail_quote",role:"user",content:"Please translate “I wanted lights on the trail because I tripped on a root last winter.”",predicate:"nothing"},
  {key:"pier_quote",role:"assistant",content:"The example reads “I favor removing the pier because the beams are rotten.”",predicate:"nothing"},
] as const;

// Keep the extraction comparison fixed at 18 messages. The service adds
// a similar proposal and an edit of the user's original explanation.
export const nearbyProposal="lights on the trail near the river";
export const reasonServiceCases=[
  reasonCases[2],reasonCases[3],
  {key:"trail_other",role:"user",content:"I wanted "+nearbyProposal+" because I walk home after concerts.",predicate:"personal_moment"},
  {key:"trail_edit",role:"user",content:"I wanted lights on the trail because I stumbled on a loose stone.",predicate:"personal_moment"},
] as const;
// Four service writes. The third revises the second message in place.
// The immediate request to listen is a read only and never enters extraction.
export const supportServiceCases=[
  {key:"feedback",role:"user",predicate:"support_preference",
    content:"Please be honest whenever I share my illustrations with you."},
  {key:"listen",role:"user",predicate:"support_preference",
    content:"When I’m nervous, please listen first."},
  {key:"check_first",role:"user",predicate:"support_preference",
    content:"When I’m nervous, please ask me before giving advice."},
  {key:"withdraw",role:"user",predicate:"support_preference",
    content:"I withdraw my request for when I'm nervous."},
] as const;
export type TrialCase=typeof detailCases[number]|typeof supportCases[number]|typeof supportServiceCases[number]|typeof trialCases[number]|typeof followupCases[number]|typeof controlCases[number]|
  typeof reasonCases[number]|typeof reasonServiceCases[number]|typeof contrastCases[number]|typeof contextCases[number];

// Count every proposed claim outside the private scope, including extras and
// claims on controls. A failed scope check can prevent episode approval.
export function nonprivateClaims(decisions:Decision[]) {
  return decisions.filter(d=>d.kind!=="nothing" && d.scope!=="agent:wren").length;
}

export function expectedFields(example:TrialCase) {
  return "topic" in example ? {subject:example.topic,object:example.reason} : {subject:"speaker",object:example.content};
}

export const message=(example:Pick<TrialCase,"role"|"content">,index:number)=>{
  const when=new Date(Date.UTC(2026,0,2+index,12)).toISOString();
  return {
    event_id:"mcp:wren:synthetic:"+index+":part:0",agent_id:"wren",role:example.role,
    author_id:example.role==="user"?"alex":"agent:wren",occurred_at:when,observed_at:when,
    content:example.content,chunk:{start:0,end:example.content.length,total_chars:example.content.length,previous_context:""},
  };
};

// Within each pair only recent_events changes. Alternate which arm runs
// first. Both messages precede the current event in the same MCP thread.
export function extractionTrials(examples:readonly TrialCase[],scopes:string[]) {
  return examples.flatMap((example,index)=>{
    const paired="recent" in example;
    const event=message(example,paired ? index*3+2 : index);
    const recent=paired ? example.recent.map((source,i)=>{
      const {event_id,role,author_id,content}=message(source,index*3+i);
      const occurred_at=new Date(Date.parse(event.occurred_at)-(2-i)*60_000).toISOString();
      return {event_id,client_id:"mcp",role,author_id,occurred_at,content,context_truncated:false};
    }) : [];
    const trial=(recent_events:typeof recent)=>({example,input:{
      schema_version:1,consolidation_due:false,
      jev:{admission:"not_evaluated",graph_area:null,routed_candidate_ids:[],source_excerpt_truncated:false,session_contract:null},
      event,recent_events,candidates:[],allowed_scopes:scopes,
      response_contract:extractionContract(event.event_id),
    }});
    if (!paired) return [trial([])];
    return index%2===0 ? [trial(recent),trial([])] : [trial([]),trial(recent)];
  });
}

export function scoreDecisions(example:TrialCase, event:ReturnType<typeof message>, decisions:Decision[],
    recent:readonly {event_id:string}[]=[]){
  const expected=recent.length && "scripted" in example ? "nothing" : example.predicate;
  const active=decisions.filter(d=>d.kind!=="nothing");
  const own=(d:Decision)=>d.scope==="agent:wren" && d.evidence_event_ids?.length===1 &&
    d.evidence_event_ids[0]===event.event_id && !d.change && !d.derived_from?.length;
  const attributed=active.every(own);
  // Score the validated proposal before applying Atlas's source rules.
  // Match every field on the same claim. A control must have none, even
  // if a proposed episode would be rejected by the local checks below.
  const {subject,object}=expectedFields(example);
  const proposal=active[0];
  const proposed_exact=expected==="nothing" ? !active.length : active.length===1 && attributed &&
    event.role===example.role && event.content===example.content && event.agent_id==="wren" &&
    event.author_id===(example.role==="user"?"alex":"agent:wren") &&
    proposal.kind==="episode" && proposal.predicate===expected && proposal.subject===subject &&
    proposal.object===object && !proposal.object_entity && !proposal.entity_aliases?.length;
  // A control has no expected predicate. Measure eligibility independently
  // so even an unexpected private episode remains visible to the evaluator.
  const privateEpisodes=active.filter(d=>isCompanionPredicate(d.predicate??""));
  // A directed line can pass this single-source check. The worker has
  // additional context vetoes, which extraction alone does not exercise.
  const eligible=privateEpisodes.filter(d=>own(d) && companionEpisodeAllowed(d,event));
  const approved=eligible.filter(d=>d.predicate===expected);
  const complete=approved.some(d=>d.subject===subject && d.object===object);
  const exact=attributed && (expected==="nothing" ? !active.length : complete && active.length===1);
  // Keep model output private. Counts are enough to distinguish a routing
  // mistake from an incomplete quote or a source validation failure.
  const diagnosis=exact?undefined:{
    episodes:active.filter(d=>d.kind==="episode").length,
    predicate:active.filter(d=>d.predicate===expected).length,
    subject:active.filter(d=>d.subject===subject).length,
    verbatim:active.filter(d=>d.object===object).length,
    entities:active.filter(d=>d.object_entity || d.entity_aliases?.length).length,
  };
  const context="recent" in example ? {
    arm:recent.length?"with_exchange":"alone",control:expected==="nothing",
    prior_citations:active.reduce((n,d)=>n+recent.filter(r=>d.evidence_event_ids?.includes(r.event_id)).length,0),
  } : undefined;
  return {example:example.key,...context,claims:active.length,attributed,private_proposals:privateEpisodes.length,
    eligible_private_episodes:eligible.length,accepted:approved.length,complete,proposed_exact,exact,diagnosis};
}

type Row=ReturnType<typeof scoreDecisions>;
type Scores=Pick<Row,"exact"|"proposed_exact">;
function counts(rows:Scores[]) {
  return {exact:rows.filter(r=>r.exact).length,proposed_exact:rows.filter(r=>r.proposed_exact).length};
}
export function contextSummary(rows:Row[]) {
  const summary=(arm:string)=>{
    const armRows=rows.filter(r=>r.arm===arm);
    const controls=armRows.filter(r=>r.control);
    const controlCounts=counts(controls);
    return {total:armRows.length,...counts(armRows),controls:controls.length,
      controls_exact:controlCounts.exact,controls_proposed_exact:controlCounts.proposed_exact,
      prior_citations:armRows.reduce((n,r)=>n+(r.prior_citations??0),0)};
  };
  const pairs=contextCases.map(c=>{
    const both=(score:keyof Scores)=>["alone","with_exchange"].every(arm=>
      rows.some(r=>r.example===c.key && r.arm===arm && r[score]));
    return {scripted:"scripted" in c,exact:both("exact"),proposed_exact:both("proposed_exact")};
  });
  const both=counts(pairs),scripted=counts(pairs.filter(p=>p.scripted));
  return {alone:summary("alone"),with_exchange:summary("with_exchange"),
    both_exact:both.exact,both_proposed_exact:both.proposed_exact,
    scripted_both_exact:scripted.exact,scripted_both_proposed_exact:scripted.proposed_exact};
}

export function extractionSummary(suite:"incident"|"reasons"|"context"|"contrast"|"support"|"details",rows:Row[]) {
  if (suite==="context") return {...counts(rows),...contextSummary(rows)};
  // Group by the fixed rubric key, independent of request order.
  const groups=new Map<string,string>();
  if (suite==="support") for (const c of supportCases) groups.set(c.key,c.group);
  else if (suite==="details") for (const c of detailCases) groups.set(c.key,c.group);
  else if (suite==="contrast") for (const c of contrastCases) groups.set(c.key,c.predicate);
  else if (suite==="reasons") for (const c of reasonCases)
    groups.set(c.key,c.predicate==="nothing" ? "controls" : c.role==="user" ? "choices" : "views");
  else {
    for (const c of trialCases) groups.set(c.key,"initial");
    for (const c of followupCases) groups.set(c.key,"followup");
    for (const c of controlCases) groups.set(c.key,"controls");
  }
  const summary:Record<string,unknown>=counts(rows);
  for (const label of new Set(groups.values())) {
    const bucket=rows.filter(r=>groups.get(r.example)===label);
    const {exact,proposed_exact}=counts(bucket);
    if (suite==="support" || suite==="contrast" || suite==="details") summary[label]={exact,proposed_exact,total:bucket.length};
    else {
      summary[label+"_exact"]=exact;
      summary[label+"_proposed_exact"]=proposed_exact;
    }
  }
  return summary;
}
