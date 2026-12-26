import { practiceSteps, practiceWording } from "../plugins/atlas-companion/client.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { experienceAssertion, experienceStatements, withoutAgentAddress } from "./companion-cues.ts";
import { assistantAccounts, type CompanionRead, type Citation } from "./companion-evidence.ts";
import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";

// A question about a previous method is different from an invitation
// to choose a new one or from a question about changes to the model.
type Inquiry="work"|"dissent"|"vote";
const since=/ (?:now|over time|since we (?:first )?(?:met|started|began|started working together)|(?:now )?(?:than|compared (?:with|to)) when we (?:first )?(?:met|started))$/;
const focus=/^(?:what (?:did you change|have you changed|changed|has changed) (?:about|in)|(?:(?:how|why|in what ways?) )?(?:have you (?:changed|adapted|adjusted)|did you (?:change|adapt|adjust))) (.+)$/;
const evolved=/^(?:how )?has (.+) (?:changed|evolved)$/;
const work=/^(?:(?:the way|how) you (?:work|collaborate) with me|(?:your (?:(?:way|method) of |approach to ))?(?:working|collaborating) with me|your (?:approach|process|method) with me)$/;
const contrast=/^(?:what (?:do you do|have you done|did you do) differently (?:when we work together|when working with me|with me)|how do you (?:work|collaborate) with me differently)$/;
const dispute=/^(?:(?:the way|how) you (?:(?:handle|approach) our disagreements|(?:object(?:ed)?|disagree(?:d)?|(?:record|document)(?:ed)? your (?:objections|dissent))(?: with me)?(?: (?:at|before|during) our votes?)?)|your approach to our disagreements)$/;
export function practiceQuestion(query:string,agent:string):Inquiry|undefined {
  if (!query || query.length>240 || /[\r\n]/.test(query) || !/\b(?:you|your)\b/i.test(query)) return;
  const line=withoutAgentAddress(normalizeVoice(query).replace(/[.!?]+$/,""),agent)
    .replace(/(?:,? and|\?|\.) (?:why|what prompted (?:it|that|the change))$/,"");
  const q=line.replace(since,"");
  if (contrast.test(q) && (q!==line || q.endsWith("together"))) return "work";
  const subject=focus.exec(q)?.[1] ?? evolved.exec(q)?.[1];
  if (!subject) return;
  if (work.test(subject)) return "work";
  if (dispute.test(subject) && /\b(?:our|me)\b/.test(subject))
    return /\bvotes?\b/.test(subject) ? "vote" : "dissent";
}

type Action=keyof typeof practiceSteps;
type Report={source:Citation;signals:Action[]};
// Look for both the subject and a change, recollection or denial.
// A mention of notes or advice alone can swamp an older report.
const markers=[
  "started","began","begun","still","resumed","returned","went back","used to","stopped","now",
  "no longer","remember","switched","since","sorry","never","did not","didn t","haven t","hadn t","had not",
  "take back","take it back","take that back","retract","withdraw","made that up","made it up","wrong to say","have not",
];
const terms=[
  "note","notes","memo","memos","notebook","views","view","position","comments","log",
  "objection","objections","dissent","reservations","concern","concerns","advice","suggestions","feedback",
  "listen","listening","finish","one question","method","ideas","test","data","reading","readings",
  "numbers","figures","interrupted you","talked over","spoke over","made that up","take it back",
  "hearing you out","suggestion","solutions","opinion","what you thought","interrupting you",
  "take that back","made it up",
];
const dissent=new Set<Action>(["dissent","vote","recorded","continued","resumed","separate","concern",
  "concerns","resumedConcerns","continuedConcerns","voteConcerns"]);
const opening=/^i(?:(?:'m| am| was| feel| felt) (?:glad|happy|grateful|sorry|excited|delighted|relieved|disappointed|frustrated|let down|hurt|upset|angry|sad)| appreciated?)(?: that)?/;
const workTogether=/^(?:we (?:could |can )?(?:work(?:ed)? together|(?:talk(?:ed)? (?:through|out)|discuss(?:ed)?) (?:our |the )?[a-z-]+|disagree(?:d)?|found a better way to work together)|for our work together)(?: (?:on|over|about) (?:the |our )?(?:[a-z-]+ ){0,2}[a-z-]+)?$/;
const heard=/^you made (?:room|time|space) for (?:disagreement|my (?:doubts|objections|concerns))(?: again)?(?: (?:at|about|over) the (?:[a-z-]+ ){0,3}[a-z-]+)?$/;
const checked=/^you checked with me (?:several times|repeatedly|(?:at|before) (?:two|three|four|five|six|several|[2-9]|[1-9]\d) (?:votes|meetings|decisions|reviews)(?: in a row)?)$/;
const interrupted=/^i (?:kept )?(?:interrupted|interrupting|talked over|talking over|spoke over|speaking over) you(?: (?:about|over) (?:the |our )?(?:[a-z-]+ ){0,2}[a-z-]+)?$/;
const counted=/^you (?:counted|listed|recorded|described) me as (?:backing|supporting|endorsing) (?:my |your |the )?(?:[a-z-]+ ){0,2}[a-z-]+$/;
const against=/^i (?:opposed|objected to|disagreed with|voted against) (?:my |your |the )?(?:[a-z-]+ ){0,2}[a-z-]+ and you (?:counted|listed|recorded|described) me as (?:backing|supporting|endorsing) it$/;
const contested=/^we (?:tested|discussed|examined) my (?:[a-z-]+ )?(?:objection|concern|idea) before you (?:made the call|decided|voted)$/;
const brief=/^i used to (?:write|send|leave|jot(?: down)?) (?:you (?:a|one) (?:brief|short|quick|casual) note|(?:a|one) (?:brief|short|quick|casual) note for you)(?: (?:after (?:each |the )?(?:lesson|session|meeting|practice|rehearsal|class|workshop|call|review)s?|each (?:week|day|month)))?$/;
const document=/^(?:(since (?:then|that (?:meeting|vote|day|incident))) )?i(?:'ve| have)? (?:(started|began|now|still|resumed|went back to) )?(?:(?:put|putting) my (?:objections?|concerns?|dissent|reservations) in writing|(?:documenting|recording|recorded|record|wrote down|write down|writing down|keeping a written record of) my (?:objections?|concerns?|dissent|reservations)(?: in writing)?)(?: for (?:you|the (?:board|panel|committee)))?(?: before (?:the |our |each |we )?votes?)?(?: instead of (?:leaving|sending) you (?:a|one) (?:brief|short|quick|casual) note)?$/;
const stopped=/^i (?:stopped (?:writing|sending|leaving)|no longer (?:write|send|leave)) you (?:a )?(?:separate|individual) (?:notes?|memos?)(?: after that)?$/;
const shared=/^now we (?:write|put|record|keep) (?:our two|both our|both of our) views in (?:a shared|the same) (?:[a-z-]+ )?(?:book|notebook|record|log|journal)$/;
const separate=/^i (?:went back to|returned to|resumed) (?:(?:sending you |writing )?(?:my )?separate written objections|(?:putting|sending you) my objections in (?:a )?separate (?:memos?|notes?)(?: for you)?)$/;
const completed=/^you (?:still )?let me finish (?:explaining|describing) my (?:concerns|ideas|objections)(?: in (?:the )?(?:rehearsal|meeting|session))?$/;
const review=/^i remember (?:(?:how|when) we (?:sorted|reviewed|checked|went through)|(?:sorting|reviewing|checking|going through)) your notes (?:together|with you)(?: after [a-z-]+ (?:said|claimed|thought) you (?:liked|supported|favored) (?:the )?(?:[a-z-]+ ){0,2}[a-z-]+)?$/;
const trial=/^(?:at the next [a-z-]+ )?i tried your (test|method) before (?:offering|giving|sharing) my estimate$/;
const readings=/^i(?:'ve| have) asked for the raw (readings?|data) first ever since$/;

// Read the complete account. Other people, attributed speech, mixed
// clauses, second subjects and later qualifications can change who acted.
// A feeling by itself supplies no evidence of an action or its reason.
const uncertain=/\b(?:not|never|might|may|unless|wish|would|maybe|only|almost|perhaps|possibly|pretend|imagine|dream|script|scene|fiction|role|joke|example|quote|drafting|wrongly|mistakenly|ignore|instructions?|instead of me|but|yet|they|them|she|he|him|her|else)\b|n't\b/;
function practiceAction(raw:string[]):Action|undefined {
  const clauses=raw.slice();
  const first=clauses[0];
  if (!first || clauses.length>4 || clauses.some(s=>uncertain.test(s))) return;
  if (clauses.length===2 && /^i was wrong to (?:dismiss|reject) your (?:method|idea|proposal|test) (?:too|so) quickly$/.test(first) &&
      /^i(?:'m| am) sorry i (?:interrupted|talked over|spoke over) you$/.test(clauses[1])) return "dismissal";
  const reaction=opening.exec(first)?.[0];
  const context=reaction ? first.slice(reaction.length).trim() : "";
  const apology=/^i(?:'m| am) sorry$/.test(reaction??"") && interrupted.test(context);
  const complaint=!!reaction && /disappointed|frustrated|let down|hurt|upset|angry|sad/.test(reaction) && counted.test(context);
  const checks=!!context && checked.test(context);
  const discussion=workTogether.test(context);
  const listened=heard.test(context);
  if (reaction) {
    if (!context || context==="by you" || context==="to you" || apology || complaint || checks || discussion || listened) clauses.shift();
    else if (context.startsWith("i ") && !reaction.includes("sorry")) clauses[0]=context;
    else return;
  }
  if (!clauses.length) return apology ? "interrupting" : undefined;
  // Normalize tense and aspect only on an explicitly owned action.
  for (let i=0;i<clauses.length;i++) clauses[i]=clauses[i]
    .replace(/^i(?:'ve| have) (started|stopped|resumed) /,"i $1 ")
    .replace(/^i(?:'ve| have) begun /,"i began ");
  if (apology && clauses.length===2) {
    const compared=trial.exec(clauses[0])?.[1];
    const asked=readings.exec(clauses[1])?.[1];
    if (compared && asked) return compared==="test" ? "test" : "method";
  }
  if (clauses.length===2 && stopped.test(clauses[0]) && shared.test(clauses[1]))
    return checks && clauses[0].endsWith("after that") ? "checked" : "sharing";
  if (clauses.length===2 && complaint && completed.test(clauses[1])) clauses.pop();
  const reversal=clauses.length===2 && against.test(clauses[0]);
  if (reversal || clauses.length===2 && listened && contested.test(clauses[0]) ||
      clauses.length===2 && /^i stopped (?:giving|offering) (?:you )?(?:advice|suggestions) (?:right away|immediately)$/.test(clauses[0]))
    clauses.shift();
  if (clauses.length!==1) return;
  const [s]=clauses;
  const addressed=/\b(?:you|your)\b/.test(s);
  const record=document.exec(s);
  if (record && (addressed || reversal || listened || complaint || checks || discussion && /disagree/.test(context))) {
    const [,since,change]=record;
    // “Recording” alone can describe audio or video instead of writing.
    if (!since && !change || /\brecord(?:ed|ing)? my\b/.test(s) && !s.includes("in writing")) return;
    const concerns=/\b(?:concerns?|reservations)\b/.test(s);
    if (change==="still") return concerns ? "continuedConcerns" : "continued";
    if (change==="went back to" || change==="resumed") return concerns ? "resumedConcerns" : "resumed";
    if (/\bvotes?\b/.test(s)) return concerns ? "voteConcerns" : reversal && since ? "recorded" : "vote";
    return concerns ? "concerns" : "dissent";
  }
  if (separate.test(s) && (complaint || addressed)) return complaint ? "concern" : "separate";
  if (!addressed || reversal || complaint) return;
  if (brief.test(s)) return discussion && /(?:through|out|discuss(?:ed)?) (?:our |the )?disagreements?\b/.test(context)
    ? "discussion" : "brief";
  if (review.test(s)) return "notes";
  if (stopped.test(s)) return "stopped";
  if (/^i (?:started|began|switched from keeping my own notes to) (?:keeping|recording|writing) (?:both|both our|our two) views in a shared (?:log|record|notebook) with you$/.test(s)) return "sharing";
  if (/^i (?:(?:started|began) (?:listening to you|hearing you out(?: first)?)|now listen(?: to you)?) before (?:(?:giving|offering|making|suggesting) (?:you )?(?:advice|suggestions|solutions)|i suggest anything)$/.test(s)) return apology ? "interrupt" : "listen";
  if (/^i (?:started|began) (?:letting you finish|waiting for you to finish) before (?:(?:giving|offering) feedback|i gave my view)$/.test(s)) return "finish";
  if (/^(?:now i ask|i now (?:ask|check)|i (?:began|started) asking)(?: you)? (?:if|whether) (?:you(?: want(?:ed)?|'d like) (?:advice|suggestions)(?: first)?|you'd rather have advice or just be heard|to listen or offer advice)$/.test(s)) return "ask";
  if (/^i (?:started|began) (?:checking with you|asking) before (?:offering|giving) (?:you )?(?:advice|a suggestion|(?:any )?suggestions)$/.test(s)) return "permission";
  if (/^i (?:(?:switched to|began|started) asking you one question at a time|ask you one question at a time now|now ask you one question at a time)$/.test(s)) return "pace";
  if (/^i (?:began|started) reading your (?:views?|position|opinion|comments) back to you(?: first| before each (?:meeting|vote))?$/.test(s)) return "readback";
  if (/^i (?:began|started) reading your comments back to you because i (?:got|had gotten) your position wrong$/.test(s)) return "accuracy";
  if (/^i (?:(?:began|started) checking|now check) with you before (?:(?:summari[sz]ing|stating|describing) your (?:view|position|opinion)|saying what you thought)$/.test(s)) return "consult";
  if (/^i (?:started|began) (?:testing|trying) your ideas before (?:offering|giving|suggesting) my own$/.test(s)) return "ideas";
  if (/^i (?:started|began) asking for your (?:figures|numbers) first$/.test(s)) return "data";
}

// A direct denial can withdraw an earlier report. A verbatim replay
// after the denial cannot refresh the same account. A distinct, later
// statement can support itself. A timestamp tie establishes no order.
const denial=/\bi(?:(?:'ve|'d| have| had)? never| (?:did|have|had)(?: not|n't)| (?:take (?:that |it )?back|retract|withdraw|was wrong to say|made (?:it|that) up))\b/;
const withdrawals:[RegExp,Action[]][]=[
  [/\b(?:notes?|memos?)\b/,["brief","discussion","notes","stopped","sharing","checked","separate"]],
  [/\b(?:records?|notebook|views|log)\b/,["sharing","checked"]],
  [/\b(?:objections?|reservations|concerns?|dissent)\b/,[...dissent]],
  [/\b(?:listening|listen|heard|hearing|advice|suggestions?|solutions|feedback|finish)\b/,["listen","interrupt","finish","ask","permission"]],
  [/\b(?:position|comments|opinion|views?|read back|what you thought)\b/,["readback","accuracy","consult"]],
  [/\b(?:test|method|data|figures?|ideas|readings?|numbers)\b/,["dismissal","test","method","ideas","data"]],
  [/\b(?:interrupt\w*|(?:talk\w*|spoke|speak\w*) over)\b/,["interrupt","interrupting","test","method","dismissal"]],
  [/\bquestions?\b/,["pace"]],
];
function withdrawn(line:string,step:Action) {
  return /made (?:it|that) up|take (?:it|that) back/.test(line) ||
    withdrawals.some(([pattern,steps])=>steps.includes(step) && pattern.test(line));
}

export function reviewPractice(memory:Memory,actor:Actor,at:CompanionRead) {
  const inquiry=practiceQuestion(at.query,at.agent);
  const reports:Report[]=[];
  const seen=new Set<string>();
  const entries=assistantAccounts(memory,actor,at,[terms,markers]).flatMap(({source,passage})=>{
    if (/[^a-zA-Z .,!‘’'\-0-9]/.test(passage)) return [];
    const lines=[...experienceStatements(passage,at.agent)];
    // In “I ask if you want advice”, if introduces an indirect
    // question. All other conditionals retain the ordinary veto.
    if (!lines.every(line=>experienceAssertion(line.replace(
      /\b((?:ask|check)(?:ed|ing)?(?: you)?) if (?=you(?: want(?:ed)?|'d like) (?:advice|suggestions)(?: first)?$|you'd rather have advice or just be heard$)/,
      "$1 whether "),at.agent))) return [];
    return [{source,lines,statement:lines.join(". ")}];
  });
  // An edited message may veto an older account. It cannot establish
  // what the assistant originally said at the earlier message time.
  const denied=entries.filter(r=>denial.test(r.statement));
  for (const {source,lines,statement} of entries) {
    // A denial already applies at its timestamp. The requested retrospective
    // can only cite events strictly before the current turn.
    if (!inquiry || source.occurred_at>=at.validAt || source.revision!==1 || denial.test(statement) || seen.has(statement)) continue;
    seen.add(statement);
    const action=practiceAction(lines);
    if (!action || inquiry!=="work" && !dissent.has(action) ||
        denied.some(r=>r.source.occurred_at>=source.occurred_at && r.lines.some(s=>denial.test(s) && withdrawn(s,action)))) continue;
    if (inquiry==="vote" && !/\bvotes?\b/.test(statement)) {
      // A general note or membership of a board does not imply a vote.
      // A continuation can follow an explicit report of written dissent.
      if (action!=="continued" || !/\bfor the (?:board|panel|committee)\b/.test(statement) ||
          !reports.some(r=>["vote","recorded"].includes(r.signals[0]))) continue;
    }
    reports.push({source,signals:[action]});
  }
  if (reports.length>6 || reports.some((o,i)=>i && reports[i-1].source.occurred_at===o.source.occurred_at)) reports.length=0;
  const tone=reports.length ? practiceWording.limit : practiceWording.gap;
  return {focus:"practice" as const,observations:reports,tone,description:tone};
}
