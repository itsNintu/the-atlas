import { normalizeVoice } from "./companion-contract.ts";
import { privateReport, sensitive } from "./companion-private-report.ts";

// A catch-up needs a spoken invitation and a recent, complete account of
// one specific event. A greeting, an achievement or an assistant promise
// by itself supplies neither. There is no background reminder or write.
export type OccasionRequest = {topic?:string; feeling?:string; past:boolean};

// Ordinary events have a narrow vocabulary because a bare feeling could
// otherwise bring back an illness, a confidence or someone else's story.
// In particular, a test is not necessarily a school test.
const event=/^(?:audition|recital|performance|concert|show|match|race|meet|game|competition|contest|tournament|marathon|gig|presentation|speech|interview|graduation|exhibition|rehearsal|class|lesson|solo|tryout|showcase|debate|lecture|festival|workshop|exam|final|finals|opening|reading|play|signing|test|talk|relay|finale|meetup|seminar|conference|practice|fair|premiere|launch|triathlon|showing|ceremony)$/;
const activity=/^(?:piano|violin|drum|guitar|cello|flute|ballet|choir|dance|singing|comedy|art|music|musical|jazz|orchestra|band|school|college|university|theatre|theater|drama|gallery|book|poetry|writing|photography|painting|pottery|ceramics|cooking|spelling|chess|robotics|science|maths?|history|physics|english|spanish|french|language|driving|swim|swimming|track|archery|tennis|football|basketball|baseball|soccer|cricket|hockey|volleyball|cycling|running|gymnastics|skating|job|work|research|film|acting|creative|debate|half|varsity|junior|senior|team|club|community|standup|speaking|talent|field)$/;
const ordinal=/^(?:first|second|third|big|next|final|last|solo|local|regional|national|public|live|annual|spring|summer|fall|autumn|winter)$/;
function occasionName(topic:string) {
  if (/^(?:first|last) day (?:of|at) (?:school|college|university|work)$/.test(topic)) return true;
  const words = topic.split(" ");
  const head = words.pop()!;
  if (words.length > 3 || !event.test(head)) return false;
  if (head === "test" || head === "exam")
    return /^(?:driving|school|college|university|maths?|history|science|physics|english|spanish|french|language|piano|violin|music|ballet)$/.test(words.at(-1) ?? "") &&
      words.slice(0,-1).every(w=>ordinal.test(w));
  return words.every(w=>activity.test(w) || ordinal.test(w));
}

const feeling = "(?:nervous|anxious|scared|worried|excited|thrilled|apprehensive|jittery|hopeful|eager|pumped|terrified|uneasy)";
const degree = "(?:(?:a little|a bit|really|pretty|quite|so|very|super|incredibly|kind of|rather|a little bit) ){0,2}";
const anticipatedFeeling = "(?:" + degree + "(" + feeling + ") (?:about|for)|(?:really )?(looking forward to|dreading))";
const indirect = new RegExp("^(?:what|(?:the|that) thing|something) (?:that )?(?:i (?:said|told you|mentioned) )?i was (?:feeling )?" + anticipatedFeeling + "$");
const specific = new RegExp("^(?:the|that|my) ([a-z]+(?: [a-z]+){0,3}?)(?: (?:that )?i was (?:feeling )?" + anticipatedFeeling + ")?$");
const previous = new RegExp("^(?:how )?" + degree + "(" + feeling + ") i was (?:before|about) (?:my|the) ([a-z ]+)$");
const reminder = /^(?:(?:do you|can you|did you|you) )?(?:still )?remember (.+?)\?+ (.+)$/;
const done = /^(?:well,? )?(?:it(?:'s| is) (?:(?:finally|now|all) )?(?:over|done|finished)|it (?:finally |just )?happened|i (?:finally )?did it|(?:do you )?want to hear how it went)$/;
const news = /^(?:i(?:'ve| have) got an update|i have (?:news|an update)|i just got back|ask me about it)$/;
const ask = /^(?:(?:could|can|will|would) you )?(?:please )?ask me (?:(?:a question )?about (.+)|how (.+) went)$/;
const share = /^(?:(?:(?:do you )?want|would you like) to (?:know|hear)|i(?:'m| am) ready to talk about|let me tell you) how (.+) went$/;
const offer = /^(?:(?:do you )?want|would you like) (?:a quick |an )?update (?:about|on) (.+)$/;
const update = /^(?:i have|i've got|i have got) (?:an|a quick) update (?:on|about) (.+?)[.!] (?:do you remember|want to hear it)$/;
const back = new RegExp("^i (?:had|finished|just got back from) my ([a-z ]+)[.!] (?:do you )?remember how " + degree + "(" + feeling + ") i was$");

// "Ask me about the recital" leaves it open whether the event took
// place. The date of a plan can never resolve that.
function invited(line:string) {
  const question = ask.exec(line);
  const past = share.exec(line)?.[1] ?? question?.[2] ??
    /^i (?:finally )?did it[.!]+ (?:do you )?remember (.+)$/.exec(line)?.[1];
  if (past) return {label:past, past:true};
  const general = question?.[1] ?? offer.exec(line)?.[1] ?? update.exec(line)?.[1];
  if (general) return {label:general, past:false};
  const check = reminder.exec(line.replace(/ (?:now|at last)$/, ""));
  if (check) {
    const past = done.test(check[2]);
    if (past || news.test(check[2])) return {label:check[1], past};
  }
}

export function occasionRequest(text:string, agent:string):OccasionRequest | undefined {
  if (text.length > 200 || !/\b(?:remember|ask|went|update)\b/i.test(text)) return;
  let line = normalizeVoice(text).replace(/[.?!]+$/, "");
  line = line.replace(/^(?:hey|hi|hello)[,.!] /, "");
  if (line.startsWith(agent + ", ")) line = line.slice(agent.length + 2);
  if (line.startsWith("hi " + agent + ". ")) line = line.slice(agent.length + 5);
  line = line.replace(/^(?:i'm back|i am back|i just got back)[.!]+ /, "");
  const ended = back.exec(line);
  if (ended && occasionName(ended[1])) return {topic:ended[1], feeling:ended[2], past:true};
  const request = invited(line);
  if (!request) return;
  const {label, past} = request;
  const mood = indirect.exec(label);
  if (mood) return {feeling:mood[1] ?? mood[2], past};
  const named = specific.exec(label);
  if (named && occasionName(named[1])) return {topic:named[1], feeling:named[2] ?? named[3], past};
  const before = previous.exec(label);
  if (before && occasionName(before[2])) return {topic:before[2], feeling:before[1], past};
}

const day = "(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)";
const part = "(?:morning|night|afternoon|evening)";
const when = "(?:tomorrow(?: " + part + ")?|tonight|today|this (?:" + part + "|week|weekend)|(?:next |on )?" +
  day + "(?: " + part + ")?|next (?:week|weekend)|in (?:one|two|three|a few) days?)(?: at (?:[1-9]|1[0-2])(?::[0-5][0-9])? [ap]m)?";
const future = "(?:coming up(?: " + when + ")?|" + when + ")";
const state = "(?:i(?:(?:'m| am) (?:feeling )?| feel )|feeling )";
// Keep degrees and conjunctions intact. Separating "a bit nervous but
// excited" into two scores made the host drop a feeling or overstate it.
const reaction = "(" + degree + feeling + "(?:,? (?:but|and) " + degree + feeling + ")?)";
const forward = "(" + degree + "(?:looking forward to|dreading))";
const subject = "(?:my|an?) ((?:[a-z]+ ){0,3}?[a-z]+)";
const direct = new RegExp("^(?:" + state + "(?:" + reaction + " (?:about|for)|" + forward + ")|(?:i )?(can't wait for)) " +
  subject + " " + future + "$");
const fronted = new RegExp("^" + when + ",? (?:i (?:have|play|give|take|run|attend) )?" + subject + "$");
const scheduled = new RegExp("^(?:(?:i(?:'ve got| have| have got) )?" + subject +
  " (?:(?:is|starts|begins|takes place) )?" + future + "|" + when + " is " + subject + ")$");
const follow = new RegExp("^(?:" + state + "(?:" + reaction + "(?: (?:about|for) it)?|" + forward + " it)|i (can't wait)(?: for it)?)$");

// Match the whole original message. Neither a free-floating feeling nor
// a second person's reaction can supply a missing part of the report.
export function anticipated(passage:string) {
  if (passage.length > 150 || sensitive.test(passage) || !/^[a-zA-Z0-9 '’.,!:–—-]+$/.test(passage)) return;
  const line = normalizeVoice(passage).replace(/[.!]+$/, "");
  if (privateReport(line)) return;
  const one = direct.exec(line);
  if (one) {
    // In "Feeling nervous" the only explicit first person can be "my".
    if (!line.startsWith("i ") && !line.startsWith("i'm ") && !line.includes(" my ")) return;
    return occasionName(one[4]) ? {topic:one[4], feeling:one[1] ?? one[2] ?? one[3]} : undefined;
  }
  const parts = line.split(/(?:[.!]+ |,? and (?=i\b)| *[–—] *| - )/);
  if (parts.length !== 2) return;
  const plan = scheduled.exec(parts[0]) ?? fronted.exec(parts[0]);
  const topic = plan?.[1] ?? plan?.[2];
  const reaction = follow.exec(parts[1]);
  if (!topic || !occasionName(topic) || !reaction) return;
  if (parts[1].startsWith("feeling ") && !/\b(?:i|my)\b/.test(parts[0])) return;
  return {topic, feeling:reaction[1] ?? reaction[2] ?? reaction[3]};
}

export function occasionMention(request:OccasionRequest) {
  const key = request.topic?.split(" ").at(-1) ?? request.feeling;
  return (text:string) => !!key && (" " + normalizeVoice(text).replace(/[^a-z]+/g," ") + " ").includes(" " + key + " ");
}
