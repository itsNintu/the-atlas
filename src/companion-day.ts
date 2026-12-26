import type {Condition} from "./companion-support-scope.ts";

// An opening for a difficult day does not apply to every disclosure of
// grief, anger or anxiety. Keep the occasion separate from broad hardship.
export const roughDay=/^(?:a (?:rough|hard|tough|bad|difficult) day|(?:rough|hard|tough|bad|difficult) days)$/;
export function dayScope(phrase:string):Condition|undefined {
  if (roughDay.test(phrase)) return {trigger:"rough_day"};
  const named=/^(.+?) at (.+)$/.exec(phrase);
  if (named && roughDay.test(named[1]) && dayVenue(named[2])) return {trigger:"rough_day",topic:named[2]};
}

function dayVenue(topic:string) {
  // Keep the full venue, including its qualifiers. A job, person or
  // time restriction cannot silently become a request about work.
  return /^(?:work|school)$/.test(topic) ||
      /^the (?:[\p{L}-]+ ){0,2}(?:shop|store|bakery|cafe|café|restaurant|office|studio|workshop|factory|hospital|clinic|library|museum|station|shelter|pool|gym|market|warehouse|lab|farm|park)$/u.test(topic) &&
      !/\b(?:my|our|your|their|his|her|not|or|and|at|if|unless|when|after|before|for|with|without|only|except|other|old|last|next|same)\b/.test(topic);
}

// A direct request for help now can follow an undated past day.
// Only a current report can activate a standing request on its own.
export function dayReport(line:string) {
  const match=/^(i(?:'m| am) having|i(?:'ve| have) had|(?:it|today)(?:'s| is| has been|'s been)|today was|i had) (?:such )?((?:a|another) \w+ day(?: at .+?)?)( today)?$/.exec(line);
  if (!match) return;
  const scope=dayScope(match[2].replace(/^another /,"a "));
  if (scope) return {scope,current:match[1]!=="i had" || !!match[3]};
}

// These descriptions are sufficient context for a direct request
// for help now. They cannot select a remembered response on their own.
const difficult=/^(?:rough|hard|tough|bad|difficult|awful|terrible|horrible|lousy|rotten|miserable|long|stressful|frustrating|discouraging|trying|draining|tiring|exhausting|overwhelming)$/;
const degree=/^(?:(?:so|really|very|pretty|quite|particularly|especially) ){0,2}/;
const state=/^i(?:'m| am| feel) (?:(?:still|really|so|feeling) ){0,2}(?:wound up|stressed|frazzled|tired|exhausted|tense|on edge|drained|worn out|overwhelmed)\b/;
const situation=/^(?:i(?:'m| am) (?:back |finally )?(?:at home|home|in (?:the|my) (?:[\p{L}-]+ ){0,2}(?:room|flat|apartment))|i (?:keep|can't stop) (?:replaying|thinking about) (?:it|today))$/u;
const activity=/^(?:[\p{L}-]+ ){0,3}(?:[\p{L}-]+ing|errands|meetings|work|travel|delays|problems|chores|classes|calls|appointments)$/u;
function hardDay(line:string) {
  const [first,second,...extra]=line.split(/,? (?:and|but) /);
  if (second) {
    const tired=state.exec(second)?.[0]===second;
    if (extra.length || !situation.test(second) && !tired) return false;
    const spent=/^i spent (?:all|the whole) day (.+)$/.exec(first);
    if (spent && tired && activity.test(spent[1])) return true;
    line=first;
  }
  if (dayReport(line)) return true;
  if (/^(?:today|my day) (?:really )?(?:wore me (?:down|out)|took (?:a lot|everything) out of me|was (?:a struggle|a mess|a slog))$/.test(line)) return true;
  const feeling=state.exec(line);
  if (feeling) {
    const cause=/^ (?:from|after) (.+)$/.exec(line.slice(feeling[0].length));
    if (!cause) return false;
    line=cause[1];
    const day=/^a (?:whole |full |long )?day of (.+)$/.exec(line);
    if (day && activity.test(day[1])) return true;
  }
  const report=line.replace(/^(?:my day|today)(?:'s been| has been| was| is|'s) /,"");
  if (report!==line && difficult.test(report.replace(degree,"").replace(/ (?:for|on) me$/,""))) return true;
  const description=report
    .replace(/^(?:i(?:'ve| have)? (?:just )?had|i(?:'m| am) having|i got through|it(?:'s been|'s| is| has been)|what) /,"")
    .replace(/^(?:such )?(?:an?|another) /,"").replace(degree,"");
  if (/^one of those days(?: (?:when|where) (?:nothing (?:worked|went right)|everything went wrong))?$/.test(description)) return true;
  const day=/^([a-z]+) day(?: (?:at (.+?)|for me|of (.+?)))?(?: today)?$/.exec(description);
  return !!day && difficult.test(day[1]) && (!day[2] || dayVenue(day[2])) && (!day[3] || activity.test(day[3]));
}

type Sentence={line:string;question:boolean};
const serious=/^(?:please )?(?:keep (?:it|things|this) serious|be serious|no (?:jokes|humou?r)|skip the jokes)(?: now| today| tonight| this time| for now|,? please)?$/;
const timeOrPlace=/ (?:now|right now|(?:for )?(?:tonight|today|this evening|the night)|before (?:bed|dinner|sleep|bedtime)|at home|in here|(?:for )?a (?:little )?(?:bit|while)|for (?:the next )?(?:a |one |two |five |ten |fifteen |a few |\d{1,2} )?(?:minutes?|seconds?))$/;
const constraint=/ (?:while i (?:sit|stand|wait)(?: here| for (?:the|my|a) [\p{L}-]+)?|for free|that costs nothing|without (?:spending (?:any )?money|a screen))$/u;
const goal=/(?:^| )(unwind|decompress|relax|wind down|switch off|settle down|calm down|chill out|take it easy)$/;
const method=/^(?:(?:a|an|one|two|some|any|a few|a couple of) )?(?:(?:simple|small|practical|easy|quiet|quick|brief|short|calm|gentle|low-effort) ){0,2}(?:ways?|ideas?|tips?|suggestions?|things? (?:to|i (?:can|could)) (?:do|try)(?: right now)?)$/;
const advice=/^(?:help me find|give me|suggest|recommend|offer(?: me)?|(?:walk|guide|talk) me through|i(?:'d| would) like|i (?:want|need)|what(?:'s| is| are)|got|do you have) /;

// Check the complete goal before stripping a request frame. "Relax the
// rules" and "switch off the lights" have objects of their own. A tone
// request or mention of rest alone does not give permission for advice.
export function asksToUnwind(report:string,rest:Sentence[]) {
  if (!rest.length || !hardDay(report)) return false;
  if (!rest[0].question && serious.test(rest[0].line)) rest=rest.slice(1);
  if (!rest.length || rest.length>2) return false;
  const {line,question}=rest[0];
  const follow=rest[1];
  const asks=follow?.question && !question && /^what would you (?:try|suggest|recommend)$/.test(follow.line);
  if (follow && !asks && (follow.question || !/^(?:please )?keep it (?:simple|short|brief)$/.test(follow.line))) return false;
  const request=line.replace(/^(?:today|tonight|this time|for now|seriously),? /,"")
    .replace(/,? please$/,"").replace(constraint,"").replace(timeOrPlace,"").replace(timeOrPlace,"");
  const direct=/^(?:can|could|would|will) you /;
  if (question && !direct.test(request) && !/^(?:how|what|is there|any|got|do you have)\b/.test(request)) return false;
  if (!question && /^(?:got|do you have) /.test(request)) return false;
  const action=request.replace(direct,"").replace(/^(?:please )?(?:just )?/,"");
  const [first,second,...extra]=action.split(/,? and /);
  if (extra.length || second && !serious.test(first)) return false;
  const task=second??first;
  const verb=goal.exec(task);
  if (verb) {
    const lead=task.slice(0,verb.index);
    if (/^(?:help me|(?:tell|show) me how to)$/.test(lead)) return true;
    if (question && /^(?:how (?:can|could|do|should) i|what (?:can|could|should) i (?:do|try)(?: in here)? to|is there (?:any|some)thing i (?:can|could) do to)$/.test(lead)) return true;
  }
  const offer=asks ? task.replace(/^(?:i )?need /,"") : task.replace(advice,"");
  if (task===offer && !(question && task.startsWith("any "))) return false;
  if (/^something (?:relaxing|calming)$/.test(offer)) return !!asks || !/^i\b/.test(task);
  if (/^(?:a |one )?(?:short |brief |simple )?(?:wind[- ]down|relaxation|calming) (?:exercise|routine)$/.test(offer)) return true;
  if (verb) {
    const lead=offer.slice(0,-verb[0].length);
    const ask=lead.replace(/(?: for me)? to(?: help me)?$/,"");
    return ask!==lead && method.test(ask);
  }
  const noun=offer.split(" for ");
  return noun.length===2 && method.test(noun[0]) &&
    /^(?:unwinding|decompressing|relaxing|winding down|switching off|settling down|calming down|chilling out|taking it easy)$/.test(noun[1]);
}
