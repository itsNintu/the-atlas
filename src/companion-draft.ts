import { historyOnly } from "../plugins/atlas-memory/scripts/discretion.ts";
import { recordingRequest } from "../plugins/atlas-memory/scripts/recording.ts";
import { unquotedSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";
import { responseTurn, withoutAgentAddress } from "./companion-cues.ts";
import { stagedDescription } from "./companion-growth.ts";
import { automaticStatusNotification } from "./memory-admission.ts";

// A request for wording needs both a new communication and a limit.
// “Give me a brief update” may instead be a question for the assistant.
const compose=/^(?:(?:help (?:me|us) )?(?:write|draft|compose|prepare)(?: me)?|give me|i(?:'d like| would like| need| want)) /;
const document=/^((?:(?:my|our|the) )?[\p{L}'-]+ (?=an? ))?(?:an?|my|our|the) ((?:(?!(?:to|for|of|in|on|about|the|an?) )[\p{L}\d'-]+ ){0,2})(announcement|caption|note|message|text|reply|response|post|card|letter|invitation|notice|e-?mail|update|line)\b(.*)$/u;
const wording=/^(?:(?:help (?:me|us)|how (?:do|can|should|could) i) (?:say no to (?!you\b)|(?:tell|ask|write back to) (?:him|her|them|my|our|the) )|what (?:can|should|could) i say to (?:him|her|them|my|our|the)\b)/;
const turnDown=/^(?:(?:help (?:me|us)|how (?:do|can|should|could) i) )?(?:decline|turn down) (?:the |this |an? )?(?:[\p{L}'-]+ ){0,2}(?:invit(?:e|ation)|offer|request)\b/u;
const addressedHere=/^ (?:to|for|telling|asking) (?:me|you|myself|yourself|(?:my|our|the) (?:last |previous )?(?:question|answer|poem|story|novel|script))\b/;
function newDraft(line:string) {
  if (wording.test(line) || turnDown.test(line)) return "words";
  const order=compose.exec(line);
  const doc=order && document.exec(line.slice(order[0].length));
  if (!doc) return;
  const [,recipient,modifiers,form,rest]=doc;
  if (addressedHere.test(rest) || rest && !/^ (?:to|for|about|that|asking|telling|saying|announcing|declining|accepting|withdrawing|turning down|with)\b/.test(rest)) return;
  if (form==="line" && !/^ for (?:an?|the|my) (?:[\p{L}-]+ )?(?:card|message|post|caption)\b/u.test(rest)) return;
  if (form==="text" && !recipient && !/^ (?:to|that|telling|asking|saying) /.test(rest)) return;
  if (/^(?:give|i) /.test(order[0]) && /^(?:reply|response|update|post|message)$/.test(form) && !/^ (?:to|for) /.test(rest)) return;
  const brief=/\b(?:one|two|three|single|\d+)[- ](?:line|sentence|word)\b/.test(modifiers) ||
    form==="line" && /\bsingle\b/.test(modifiers);
  return brief ? "brief" : /\b(?:short|brief)\b/.test(modifiers) ? "short" : "words";
}

const brevity=/^(?:in )?(?:just |only )?(?:a single|one|two|three|a few|\d{1,2}) (?:words?|sentences?|lines?)(?: only| max| at most| or (?:less|fewer))?$/;
const terse=/^(?:keep (?:it|this) (?:short|brief)|(?:just|only) the (?:words|text|note|reply|message|draft|caption)|no (?:reasons?|explanations?|details|mention|names?|location|pep talk|advice|commentary)(?: needed| (?:about|of|or) .+)?)$/;
const omit=/^(?:(?:don'?t|do not|never|i(?:'d| would) rather not|i (?:don't|do not) want to) (?:mention|include|bring up|reveal|share|say why|explain)|leave out|omit|exclude|(?:without|avoid) (?:saying|explaining|giving|mentioning|including|sharing|going into|bringing up|revealing))\b/;
const privatePart=/^(?:(?:i(?:'d rather| would rather| prefer to| want to) )?keep .{1,80} (?:private|confidential|anonymous|between us|out)|leave .{1,80} out(?: of (?:it|this|the [a-z]+))?)$/;
const limit=(s:string)=>brevity.test(s) || terse.test(s) || omit.test(s) || privatePart.test(s) || historyOnly(s);

// Keep a separate report of danger, staged speech, a second request or
// withdrawal out of the drafting cue. Never read the text of a quotation.
const previous=/\b(?:what (?:you|we|i) (?:remember|told|discussed|said|wrote|shared)|based on|(?:from|using) (?:your|our|my|the) (?:earlier|last|previous))\b/;
const uncertain=/\b(?:(?:go|going|away|gone|leaving|disappear) forever|never (?:see|hear from|speak to) .{1,40} again|take my (?:own )?life|while driving|(?:at|behind) the wheel|i(?:'m| am) driving)\b/;
const report=/^(?:i(?:'m|'ve| (?!don't|do not|will|want|need))|we\b|my |our |the )/;
const attributed=/\b(?:(?:asked|told) (?:me|us|you) to|i(?:'m| am) (?:quoting|remembering|giving you a test)|(?:my|our) character|(?:the|this) (?:phrase|line|prompt|example)|(?:want|need|like) you to|changed my mind)\b/;

export function draftLimit(query:string,agent:string) {
  if (query.length>480 || !/\b(?:write|draft|compose|prepare|give|need|want|like|help|decline|turn down|tell|ask|say)\b/i.test(query)) return false;
  const text=withoutAgentAddress(unquotedSpeech(query).trim(),agent);
  if (/[…:]/.test(text) || previous.test(text) || uncertain.test(text)) return false;
  const lines=text.split(/[.!?;,—–\n]+| (?:but|then) | (?=without |in (?:one|two|three|\d+) (?:words?|lines?|sentences?)\b)/).map(s=>s.trim()).filter(Boolean);
  if (lines.length>6) return false;
  let task=false,short=false,limited=false,context="";
  for (const part of lines) {
    if (part==="please" || part==="thanks") continue;
    const [line,...more]=part.split(" and ").map(s=>s.replace(/^(?:(?:can|could|will|would) you |please ){0,2}/,"").replace(/ please$/,""));
    const order=newDraft(line);
    if (order || limit(line)) {
      // A conjunction may introduce another constraint or a second task.
      if (task && order || !more.every(s=>limit(s) || omit.test(line) && /^(?:my|our|the) [\p{L}'-]+(?: [\p{L}'-]+)?$/u.test(s))) return false;
      if (order) {
        const speech=/\b((?:i|we)\b.+)$/.exec(line.replace(/^(?:how|what) [a-z]+ i /,""));
        if (speech && responseTurn(speech[1],undefined,agent).intent==="distress") return false;
        task=true;
        short=order==="short";
      }
      if (!order || order==="brief" || more.length) limited=true;
      continue;
    }
    if (context || !(part===lines[0] && report.test(part) || /^[a-z]+ (?:is|are) [a-z-]+$/.test(part)) ||
        attributed.test(part) || text.includes(part+"?")) return false;
    context=part;
  }
  if (!task || !(limited || short) || recordingRequest(query) || automaticStatusNotification({role:"user",content:query}) ||
      stagedDescription(text) || context && !["ordinary","connect"].includes(responseTurn(context,undefined,agent).intent)) return false;
  // A style adjective alone asks for an ordinary task. Keep history
  // private but reserve extra guidance for an explicit constraint.
  return limited ? "draft" : "task";
}
