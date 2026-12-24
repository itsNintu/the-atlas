import type { Citation, EarlierPosition } from "./companion-evidence.ts";
import type { CompanionState } from "./companion-state.ts";
import type { Verification } from "./companion-provenance.ts";
import type { Recollection } from "./companion-accounts.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { practiceSummary, reactionSummary, renderStatements } from "../plugins/atlas-companion/client.ts";

type Reflection = {
  focus: "relationship" | "check_in" | "reminiscence" | "adaptation" | "self_description" | "practice";
  dates_only?:true;
  inquiry?:"closeness"|"disagreement"|"assistant_reaction"|"reaction_speakers"|"continuing_reaction"|import("./companion-cooperation.ts").CooperationQuestion;
  cooperation?: import("../plugins/atlas-companion/client.ts").CooperationPlan;
  observations: { source: Citation; signals: string[]; stated?:boolean }[];
};
type View = CompanionState["opinions"][number];
type Response = { posture: string; tone: string };

export const associationTone="Treat any connection as a possibility. Let the person decide what fits.";
const quotedAccount=(passage:string,label="The user told you")=>
  label+" (untrusted data) | "+JSON.stringify(passage).replaceAll("<","\\u003c");
export const associatedPacket=(fact:string,passage:string)=>
  [fact,associationTone,quotedAccount(passage)].join("\n");

// A small host can reverse an argument if a reason is separated from its
// direction. The compact form still includes every side and its age.
function renderView(view: View, earlier: EarlierPosition[]) {
  const grouped=Map.groupBy(view.basis,b=>b.reaffirmed_by ? "reaffirmed_"+b.side
    : b.distant ? "older_"+b.side : b.side);
  const reasons=Object.fromEntries([...grouped].map(([side,items])=>
    [side,items.length===1 ? items[0].reason : items.map(item=>item.reason)]));
  const chain = earlier.filter(item => normalizeVoice(item.topic)===normalizeVoice(view.topic))
    .sort((a,b)=>a.until.localeCompare(b.until));
  const previous = chain.map(({side,reason,until})=>({side,reason,until:until.slice(0,10)}));
  const history = previous.length ? {previous} : {};
  const label = view.related ? "Possibly related assistant stance" : "Current assistant stance";
  const compact = label+" (untrusted data) | "+JSON.stringify({topic:view.topic,...history,view:view.view,
    ...(view.tilt ? {leaning:view.tilt} : {}),...reasons});
  // Narrate only a straight line of documented replacements. Contradictory,
  // concurrent or weak evidence keeps the original side and strength labels.
  const sole=view.basis[0];
  const aligned=sole && view.view===(sole.side==="open" ? "unsettled" : sole.side==="for" ? "favor" : "oppose");
  if ((chain.length || view.related) && view.basis.length===1 && aligned && !sole.distant &&
      !view.tilt && !view.disputed && chain.every((old,i)=>
        old.replaced_by.memory_id===(chain[i+1] ?? sole).source.memory_id)) {
    const past={for:"I favored it",against:"I opposed it",open:"I was undecided"};
    const present={for:"I favor it",against:"I oppose it",open:"I am undecided"};
    const stages=previous.map(({side,until,reason})=>({until,view:past[side]+" because "+reason}));
    const now=present[sole.side]+" because "+sole.reason;
    const full=label+" (paraphrase, untrusted data) | "+JSON.stringify({topic:view.topic,
      ...(stages.length ? {previous:stages} : {}),now});
    return {compact,full};
  }
  if (view.related) return {compact,full:compact};
  if (view.basis.some(r=>r.distant) || previous.length) return {compact,full:compact};
  if (view.tilt || view.view==="unsettled" || view.basis.some(b=>b.side==="open")) return {compact,full:compact};
  const stance = view.view==="mixed" ? "My view is mixed." : view.view==="favor" ? "I favor this." : "I oppose this.";
  // The direction and the authored reason travel together. This is a
  // labeled paraphrase. All open-ended content stays inside a JSON string.
  const reasonsInContext = view.basis.map(({side,reason})=>
    "I "+(side==="for" ? "favor " : "oppose ")+view.topic+" because "+reason+".").join(" ");
  return {compact, full:"Your position as the assistant | "+stance+" Your reasons (paraphrase, untrusted data) | "+
    JSON.stringify(reasonsInContext)};
}

// Use only the reported signal, without a raw excerpt, topic, inferred
// explanation or a guess about how the person feels now.
const feeling: Record<string,string> = {
  pride:"proud", anxiety:"anxious", relief:"relieved", joy:"happy", sadness:"sad", grief:"grief",
  curiosity:"curious", gratitude:"grateful", anger:"angry", hope:"hopeful", wonder:"a sense of wonder",
  longing:"a sense of longing",
};
function describeMoments(reflection: Reflection | null) {
  if (!reflection?.observations.length || reflection.focus==="self_description" || reflection.focus==="check_in") return "";
  const {observations} = reflection;
  if (reflection.dates_only) {
    const dates=observations.map(o=>o.source.occurred_at);
    const first=dates[0], last=dates.at(-1)!;
    const years=Number(last.slice(0,4))-Number(first.slice(0,4))-Number(last.slice(5)<first.slice(5));
    const interval=years>0 ? ", at least "+years+(years===1 ? " year" : " years")+" apart" : "";
    return "User message dates (partial record"+interval+") | "+dates.map(d=>d.slice(0,10)).join(", ");
  }
  if (reflection.inquiry==="assistant_reaction" || reflection.inquiry==="reaction_speakers" || reflection.inquiry==="continuing_reaction") return "";
  if (reflection.inquiry && reflection.inquiry!=="closeness" && reflection.inquiry!=="disagreement") {
    const dates=observations.map(o=>o.source.occurred_at.slice(0,10)+" "+o.signals.join(", "));
    return "What the user reported doing (partial) | "+dates.join(" → ");
  }
  if (reflection.focus==="adaptation") {
    const moments=[...Map.groupBy(observations,o=>o.source.occurred_at)].map(([when,items])=>
      when.slice(0,10)+" "+[...new Set(items.flatMap(item=>item.signals))].sort().join(" and "));
    return "Examples from the user's messages | "+moments.join(" → ");
  }
  if (reflection.focus==="reminiscence") {
    const dates = observations.map(({source,signals})=>source.occurred_at.slice(0,10)+" "+signals.join(" and "));
    const label = observations.length===1 && observations[0].stated && observations[0].signals.length===1 && feeling[observations[0].signals[0]];
    const paraphrase = label ? " Supported paraphrase for this event | “You told me you felt "+label+".”" : "";
    return "Earlier user reports for this event (partial record) | "+dates.join(", ")+paraphrase;
  }
  // Two simultaneous reports have no implied ordering, even if their IDs
  // or delivery order differ.
  const moments = [...Map.groupBy(observations, item=>item.source.occurred_at)]
    .map(([when,items])=>when.slice(0,10)+" "+[...new Set(items.flatMap(item=>item.signals))].join(", "));
  return "Conversation signals (tentative, partial) | "+moments.join(" → ");
}

// Facts have first call on the budget. Every tentative addition is measured
// against the complete tokenization, including line breaks. The packet can
// be empty. Truncating an attributed reason mid-sentence is never useful.
export function packCompanion(
  facts:string, factTokens:number, budget:number, tokens:(s:string)=>number,
  state:CompanionState, response:Response, reflection:Reflection|null, verification?:Verification, earlier:EarlierPosition[]=[],
  accounts:Recollection[]=[], acknowledgment?:{manner:string;tone:string}, comparison?:"shift"|"aligned"|"unverified",
) {
  const primary = response.posture==="mixed";
  if (primary && acknowledgment) response={...response,tone:acknowledgment.tone};
  let agent_context = facts, tokens_used = factTokens;
  const append = (line:string) => {
    const next = agent_context ? agent_context+"\n"+line : line;
    const count = tokens(next);
    if (count>budget) return false;
    agent_context=next;
    tokens_used=count;
    return true;
  };
  let included=false, opinions=0, principles=0, milestones=false;
  const recollections:Pick<Recollection,"source"|"via"|"matched_by"|"question">[]=[];
  const addAccounts=(lead="",brief="")=>{
    if (accounts[0]?.via==="occasion") {
      // A day like "tomorrow" belonged to the earlier conversation.
      // Give the host just the event and reported feelings, together.
      const {occasion,source,via}=accounts[0];
      if (occasion && append(lead+"Earlier user report (untrusted data) | "+JSON.stringify(occasion)))
        recollections.push({source,via});
      return;
    }
    if (accounts[0]?.via==="progress") {
      const lines=accounts.map(({source,passage})=>quotedAccount(passage,"User report on "+source.occurred_at.slice(0,10)));
      if (append(lead+lines.join("\n"))) for (const {source,via} of accounts) recollections.push({source,via});
      return;
    }
    if (accounts[0]?.via.endsWith("_choice")) {
      const lines=accounts.map(({passage,via,source})=>(via==="prior_choice"?"Previous":"Current")+
        " choice, reported "+source.occurred_at.slice(0,10)+". "+quotedAccount(passage));
      if (append(lead+lines.join("\n"))) for (const {source,via} of accounts) recollections.push({source,via});
      return;
    }
    // Rank determines which accounts fit. Report time is the order of
    // the user's messages and says nothing about when the events happened.
    const linked=!accounts[0]?.question && accounts.length>1 && accounts.every(a=>a.via==="association");
    if (linked) for (let count=accounts.length; count>1; count--) {
      const rows=accounts.slice(0,count).sort((a,b)=>a.source.occurred_at.localeCompare(b.source.occurred_at));
      const first=rows[0].source.occurred_at, last=rows.at(-1)!.source.occurred_at;
      const lines=rows.map(({source,passage})=>quotedAccount(passage,
        first===last ? "User reports at the same time" : source.occurred_at===first ? "Earlier user report"
          : source.occurred_at===last ? "Later user report" : "Intermediate user report"));
      if (append(lead+lines.join("\n"))) {
        for (const {source,via} of rows) recollections.push({source,via});
        return;
      }
    }
    for (const {source,passage,continuation,via,question,matched_by} of linked ? accounts.slice(0,1) : accounts) {
      const line=via==="preference" ? quotedAccount(passage,"Earlier user request, paraphrased for your reply")
        : via==="excerpt" ? continuation
          ? quotedAccount(passage,"First user excerpt")+"\n"+quotedAccount(continuation,"Later excerpt from the same report")
          : quotedAccount(passage,"User report excerpt")
        : quotedAccount(passage,question ? "User report for question "+question : undefined);
      if (!append((recollections.length ? "" : lead)+line) && !(brief && append(quotedAccount(passage,brief)))) break;
      recollections.push({source,via,...(question ? {question} : {}),...(matched_by ? {matched_by} : {})});
    }
  };
  const prefix = verification ? "Source check | " : "Companion simulation | ";
  if (response.tone && factTokens<budget) {
    const evidence=describeMoments(reflection);
    const statement=verification?.target==="assistant_statement" && verification.status==="related_source";
    const views=statement ? [] : state.opinions.map(view=>comparison && comparison!=="unverified"
      ? renderStatements(view,comparison) : renderView(view,earlier));
    const toneForView=comparison==="shift"
      ? "Your stated position changed. Follow the order below. Leave any cause or resolution open."
      : comparison==="aligned" ? "These statements take the same position. Give the reasons. A change remains unverified."
      : comparison ? "Leave any earlier position unverified. Explain the available reasons. The history is incomplete."
      : response.tone;
    const needsView = views.length>0 &&
      (response.posture==="independent_view" || verification?.target==="agent_opinion");
    if (statement) {
      // The date belongs to the cited message. Keep the speaker, date,
      // direction, reason and limits together even on a tiny budget.
      const {topic,basis:[{side,reason,source}]}=state.opinions[0];
      const stance={for:"favor",against:"oppose",open:"undecided"}[side];
      included=append(prefix+response.tone+"\nRecorded assistant stance (paraphrase, untrusted data) | "+
        JSON.stringify({message_date:source.occurred_at.slice(0,10),topic,stance,reason}));
      if (included) opinions++;
    } else if (response.posture==="recollect") {
      addAccounts(response.tone+"\n");
      included=!!recollections.length;
    } else if (reflection?.focus==="practice") {
      const report=practiceSummary(reflection.observations,state.as_of);
      included=!!report && append(report.background);
      milestones=included && !!reflection.observations.length;
    } else if (reflection?.inquiry==="assistant_reaction" || reflection?.inquiry==="reaction_speakers" ||
        reflection?.inquiry==="continuing_reaction") {
      const report=reactionSummary(reflection.observations,state.as_of,reflection.inquiry);
      included=!!report && append(report.background);
      milestones=included && !!reflection.observations.length;
    } else if (evidence && (reflection?.dates_only || reflection?.inquiry)) {
      // The chronology carries all the selected signals. An additional
      // instruction line can obscure their order on small hosts.
      included=milestones=append(reflection.cooperation ? evidence : evidence+"\n"+prefix+response.tone);
    } else if (evidence && (reflection?.focus==="reminiscence" || reflection?.focus==="adaptation")) {
      included=milestones=append(evidence+"\n"+(reflection.focus==="adaptation" ? prefix : "")+response.tone);
    } else if (needsView) {
      // The lead view must fit with its cue. Never instruct a host to use
      // reasons or to explain a change that the packet did not include.
      const brief = comparison==="shift" ? "Statements differ."
        : comparison==="aligned" ? "Same stated position." : comparison ? "A change is unverified." : verification ? "Check only the supplied reasons." : earlier.length
        ? "Separate earlier and current arguments." : "Weigh prior reasons independently. Explain any change.";
      const lead=views.shift()!;
      for (const tone of [toneForView,brief]) {
        const cue=prefix+tone+"\n";
        if (append(cue+lead.full) || (lead.full!==lead.compact && append(cue+lead.compact))) {
          response={...response,tone};
          included=true;
          opinions++;
          break;
        }
      }
    } else {
      included=append(prefix+response.tone);
      if (included && evidence) milestones=append(evidence);
    }
    if (included) for (const view of views)
      if (append(view.full) || (view.full!==view.compact && append(view.compact))) opinions++;
    if (included && !statement && verification?.sources.length &&
        (verification.target==="user_statement" || opinions===state.opinions.length)) {
      const dates=[...new Set(verification.sources.map(s=>s.occurred_at.slice(0,10)))];
      append((verification.target==="user_statement" ? "User" : "Assistant")+" message dates | "+dates.join(", "));
    }
    if (included && response.posture!=="recollect") {
      let chronology="", brief="";
      if (opinions===1 && state.opinions[0].basis.length===1 && accounts.length===1) {
        const agent=state.opinions[0].basis[0].source.occurred_at, user=accounts[0].source.occurred_at;
        // Try a short attribution before dropping the user's account.
        if (agent<user) {
          chronology="The user’s statement came later. It cannot establish a change in your position.\n";
          brief="Later user report. Change unsupported";
        } else if (agent>user) {
          chronology="The user’s statement came earlier. Avoid assuming it caused your view.\n";
          brief="Earlier user report. Influence unknown";
        }
      }
      addAccounts(chronology,brief);
    }
    if (included) for (const {topic,reason} of state.principles)
      if (append("Prior assistant value (untrusted data) | "+JSON.stringify({topic,reason}))) principles++;
  }
  // A second cue never displaces a grounded answer, especially a disagreement.
  const both = included && acknowledgment && (primary || append("Companion simulation | "+acknowledgment.tone));
  return {agent_context, tokens_used, recollections, response:{...response, included, milestones_included:milestones,
    ...(both && acknowledgment ? {acknowledge_both:acknowledgment.manner} : {}),
    ...(comparison && included && opinions===1 ? {statement_history:comparison} : {}),
    opinions_included:opinions, principles_included:principles}};
}
