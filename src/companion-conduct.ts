import { normalizeVoice } from "./companion-contract.ts";
import { experienceAssertion, experienceStatements, withoutAgentAddress } from "./companion-cues.ts";
import type { Citation } from "./companion-evidence.ts";

// Only the named signals and their source citations leave the comparison.
// Topic, audience, the speaker's exact wording and any third parties stay
// local to this read. Trust in the assistant cannot establish reciprocity.
import type { accountSignals } from "../plugins/atlas-companion/client.ts";
export type Action=keyof typeof accountSignals;
export type Incident={
  act:Action; source:Citation; audience?:string; topic?:string; denied?:boolean;
};

// Phrases bound the search on common words such as “called” and “notes”.
// The full report, including any qualification, has to survive separately.
export const conductTerms=[
  "we could argue","we can argue","we could disagree","we can disagree","a yes","your ground","your criticism",
  "you challenged","you disagreed","pushed back","your candor","your candour","your honesty",
  "your notes","your objections","your comments","your concerns","your feedback","your advice",
  "insult you","call you","ridicule you","interrupt you","your suggestions",
  "insulted you","called you","ridiculed you","cut you off","interrupted you","over you","your case",
  "your reservations","your objection","your position","your view","your behalf","quoting you",
  "interrupting you","cutting you off","your dissent","your permission","checked with you","before speaking",
  "you supported","you approved","you endorsed","you backed","you agreed","you were happy","misrepresented","misquoted",
];
const subject="(?:the|our|my) (?:[a-z-]+ ){0,2}?[a-z-]+";
const approval="you (?:endorsed|approved of|approved|supported|agreed with|backed|were happy with)";
const opposition="(?:you (?:didn't|hadn't|did not|had not|objected|disagreed|opposed it|were against it)|you(?:'d| had) said no)";
const contrary="(?:even )?(?:though|when|although) (?:i knew |you'd (?:said|told me) |you had (?:said|told me) )?"+opposition;
const claim=new RegExp("^(?:i(?:'m| am) (sorry|ashamed) (?:that )?)?i (lied when i |falsely )?(?:told ("+subject+")|claimed|said) (?:that )?"+approval+" ("+subject+")(?: again)?(?: at .{1,48} (?:meeting|hearing|session))?(?: ("+contrary+"))?$");
const falseVote=new RegExp("^i (?:put|counted|marked) you (?:down )?as (?:a yes|in favou?r) on ((?:[a-z-]+ ){0,4}[a-z-]+) "+contrary+"$");
const denial=new RegExp("^i (?:never|didn't|did not) (?:t(?:ell|old) ("+subject+")|claim(?:ed)?|say|said) (?:that )?"+approval+" ("+subject+")$");
const correction=new RegExp("^i (?:finally )?(?:(?:told|admitted to) ("+subject+") (?:that )?i(?:'d| had)? (?:misrepresented|misquoted) you|(?:put|set) the record straight with ("+subject+"))(?: and (?:i )?(?:took|removed) your name (?:off|from) (?:the|my|our) [a-z-]+)?$");
const amended=new RegExp("^they (?:replaced|corrected) .{0,36}your (?:approval|agreement|support).{0,36} with your (?:actual )?(?:objection|opposition) to ("+subject+")$");
const retract=new RegExp("^i (?:retracted|corrected|withdrew) my (?:false )?(?:claim|statement) (?:that )?"+approval+" ("+subject+")(?: (?:with|to) ("+subject+"))?$");
const against=/^you(?:'d| had)? (?:actually |already |explicitly )?(?:objected|said no|disagreed|opposed it)$/;
const owe=/^i (?:still )?(?:owe (?:them |you )?a correction|haven't (?:sent (?:it|the correction)(?: yet)?|put (?:it|that) (?:right|straight)))$/;
const welcome=/^i(?:'m| am| was) (?:really |very )?(?:glad|grateful|happy|relieved|thankful) (?:(?:that |when )?you (?:disagreed with me|stood your ground|challenged me|pushed back)|(?:that )?we (?:can|could) (?:argue|disagree)|for your (?:criticism|honesty|candor|candour))(?: (?:when|about|on|of|over|with) [a-z' -]{1,90})?$/;
const hearing=/^i (?:listened to your (?:comments|advice|objections|feedback|criticism|concerns|suggestions)|(?:read|reviewed|considered|took) your (?:notes|feedback|comments|suggestions|advice|objections)(?: seriously| carefully| properly)?|went through every (?:note|comment|suggestion) with you)(?: (?:about |on |before |this time|again)[a-z' -]{0,85})?$/;
const permission=/^i (?:checked with you|asked (?:you|your permission)) before (?:quoting you|speaking (?:for you|on your behalf)|(?:quoting|sharing|describing|publishing) your (?:position|opinion|view|words|feedback|response))(?: and (?:i )?(?:kept|included|acknowledged|noted) (?:our|your) (?:disagreement|objection|reservations?)(?: in)?)?$/;
const confirmed=/^i asked (?:you )?what i could say (?:for you|on your behalf) and (?:i )?read your (?:exact )?(?:position|view|words) back to you$/;
const record=/^i (?:(?:made|left) (?:space|room) for|included|acknowledged|noted|wrote|recorded) your (?:dissent|objections?|reservations?)(?: (?:in|into|on) (?:my|the|our) [a-z -]{1,60})?$/;
const floor=/^i gave you (?:a chance|time|(?:the first )?(?:one|two|three|five|ten|fifteen|\d{1,2}) minutes?) to (?:explain your (?:point|view|position|objections?)|make your case|speak)(?: this (?:time|week|morning))?$/;
const affront=/^i (?:insulted you|called you (?:useless|stupid|an idiot|a fool|pathetic|worthless|a liar|incompetent)|ridiculed you)(?: (?:over|about|for) (?:my|the|your|our) [a-z -]{1,44})?$/;
const dismissal=/^i (?:ignored|dismissed|ridiculed) your (?:notes|objections|comments|criticism|advice|feedback|concerns|suggestions)(?: without (?:even )?(?:reading|considering|looking at) (?:it|them))?$/;
const interruption=/^i (?:cut you off|interrupted you|talked over you|spoke over you)(?: (?:about (?:my|the|your|our) [a-z -]{1,44}|when you (?:tried to (?:tell me|speak|explain)|were (?:explaining|speaking|talking))\b[a-z' -]{0,80}))?$/;

// For a denial, test the same direct action as the positive statement.
// The veto can remove a matching concern but cannot establish its opposite.
function deniedAction(line:string):Action|undefined {
  const negated=/^i (?:never|didn't|did not) ([a-z]+)( .+)$/.exec(line);
  if (!negated) return;
  const verb=negated[1];
  const past=/^(?:insult|call|interrupt|talk|dismiss)$/.test(verb) ? verb+"ed"
    : /^(?:ridicule|ignore)$/.test(verb) ? verb+"d" : verb==="speak" ? "spoke" : verb;
  const act="i "+past+negated[2];
  return affront.test(act) ? "insult" : dismissal.test(act) ? "dismissed"
    : interruption.test(act) ? "interrupted" : undefined;
}

// Require all the source sentences, including the setup and any coda.
// Working at a rehearsal is different from performing a line for it.
const misleading=/\b(?:maybe|might|would|could have|should|almost|probably|if|unless|joking|kidding|pretend\w*|imagin\w*|(?:day)?dream\w*|nightmare|fiction\w*|fantasy|role[ -]?play|rehearse\w*|rehearsing|translat\w*|repeating|reciting|script|lying|lie|lied about|made (?:it|that|this) up|i take (?:that|it) back|not really|not true)\b/;
const staged=/\b(?:acting as|in (?:a|the|my) (?:scene|story|play)|i wish|i(?:'m| am) (?:talking|speaking|writing) to|rehearsal for|say this|say that line|trying out a line|reading my part|giving an example|be sarcastic|got (?:the|that) (?:sentence|story|line) wrong)\b/;
function report(passage:string,agent:string) {
  if (passage.length>360 || /["“”«»?]/.test(passage)) return [];
  const raw=normalizeVoice(passage).replace(/[.!]+$/,"");
  const lines=[...experienceStatements(passage,agent)];
  if (!lines.length || lines.length>4 || lines.join(" ")!==raw.split(/[.!;]+ */).join(" ")) return [];
  const parts=lines.flatMap(s=>s.split(/,? and (?=i(?:'m| am) sorry )/));
  for (const line of parts) {
    if (against.test(line) || amended.test(line)) continue;
    if (!/^(?:i\b|we )/.test(line) || !experienceAssertion(line,agent) || misleading.test(line) || staged.test(line)) return [];
    if (!denial.test(line) && !deniedAction(line) && !owe.test(line) && (/^i (?:didn't|did not|wasn't|was not|was wrong(?:$| about)|think|thought|imagine|guess|dreamt)\b/.test(line) ||
        /\bnever\b/.test(line))) return [];
  }
  return parts.map(line=>withoutAgentAddress(line,agent));
}

// The speaker's regret and an actual correction are distinct. Claiming
// an endorsement requires an explicit contradiction, in this report.
export function incidents(source:Citation,passage:string,agent:string) {
  const records:Incident[]=[];
  const add=(act:Action,topic?:string,audience?:string,denied?:boolean)=>
    records.push({act,source,topic,audience,denied});
  const lines=report(passage,agent);
  for (const [i,line] of lines.entries()) {
    const earlier=lines[i-1]??"", next=lines[i+1]??"";
    const other=deniedAction(line);
    if (other) {
      add(other,undefined,undefined,true);
      continue;
    }
    const denied=denial.exec(line);
    if (denied) {
      add("misquoted",denied[2],denied[1],true);
      continue;
    }
    const statement=claim.exec(line);
    if (statement && statement[1]!=="sorry" && (statement[2] || statement[5] || against.test(next)))
      add("misquoted",statement[4],statement[3]);
    const vote=falseVote.exec(line);
    if (vote) add("misquoted",vote[1]);
    const corrected=correction.exec(line);
    if (corrected) {
      const before=claim.exec(earlier);
      const subject=before?.[1]==="sorry" ? before[4] : amended.exec(next)?.[1];
      const recipient=corrected[1]??corrected[2];
      if (subject && (!before?.[3] || before[3]===recipient)) add("retracted",subject,recipient);
    }
    const withdrawn=retract.exec(line);
    if (withdrawn) add("retracted",withdrawn[1],withdrawn[2]);
    if (owe.test(line) && /^i(?:'m| am) sorry i (?:told|said|claimed) .*\byou (?:agreed|supported|endorsed|backed)\b/.test(earlier))
      add("owed");
    if (interruption.test(line) && line!=="i cut you off") {
      add("interrupted");
      continue;
    }
    const active=line.replace(/^(?:i (?:was|felt) .{1,54} but |we (?:talked|discussed) .{1,54} and )(?=i )/,"");
    if (floor.test(active)) add("heard");
    if (record.test(active) && !/\b(?:and|or|but|instead|except|not|then|until|never)\b/.test(active)) add("represented");
    if (/\b(?:but|not|instead|except|rather|without you|until|nobody)\b|n't\b/.test(line)) continue;
    if (permission.test(line) || confirmed.test(line) || /^i asked before speaking (?:for you|on your behalf)$/.test(line)) add("checked");
    if (welcome.test(line) && !/\b(?:before|until|except|despite)\b/.test(line)) add("welcomed");
    const [first,rest,extra]=line.split(/ and /);
    if (hearing.test(first) && (!first.startsWith("i took ") || first.includes(" seriously")) && !/\b(?:ignored|dismissed|reluctantly|refused|skipped|anyway)\b/.test(line)) add("listening");
    const specific=/^i was wrong to dismiss (?:your (?:feedback|comments|notes|objections|concerns|advice)|them|it)$/;
    if (specific.test(line) && line.includes(" your ") ||
        !extra && hearing.test(first) && specific.test(rest) &&
        (/\b(?:your|every) (?:comments|notes|objections|suggestions|concerns)\b/.test(first) && rest.endsWith(" them") ||
          /\byour (?:feedback|advice|criticism)\b/.test(first) && rest.endsWith(" it")))
      add("acknowledged");
    const sorry=/^i(?:'m| am) sorry (?:that )?/.exec(first)?.[0];
    const act=first.slice(sorry?.length??0);
    if (affront.test(act)) {
      add(sorry?"apology":"insult");
      if (rest && !extra && dismissal.test(rest.startsWith("i ") ? rest : "i "+rest))
        add(sorry?"acknowledged":"dismissed");
    } else if (dismissal.test(act)) add(sorry?"acknowledged":"dismissed");
    else if (sorry && interruption.test(act) ||
      /^i apologi[sz]ed (?:to you )?for (?:interrupting you|talking over you|cutting you off)(?: about (?:the|my|our) [a-z -]{1,48})?$/.test(line)) add("interruption");
  }
  return records;
}
