import { suggestedEnding } from "./companion-cues.ts";
import {terms,model} from "./companion-time-weights.ts";
import {topics,timeFeatures} from "./companion-time-features.ts";

const axis=new Map(terms.map((term,i)=>[term,i+1]));
const weights=model.map(([scale,data])=>Float64Array.from(atob(data),ch=>{
  const byte=ch.charCodeAt(0);
  return scale*(byte<128?byte:byte-256);
}));

export function timeScores(s:string){
  const logits=weights.map(w=>1.1*w[0]);
  let magnitude=1.21;
  for(const [word,value] of timeFeatures(s)){
    const index=axis.get(word);
    if(index===undefined) continue;
    for(let k=0;k<logits.length;k++) logits[k]+=value*weights[k][index];
    magnitude+=value*value;
  }
  const size=Math.sqrt(Math.max(20,magnitude)),peak=Math.max(...logits);
  const probs=logits.map(x=>Math.exp((x-peak)/size));
  const sum=probs.reduce((u,v)=>u+v);
  return topics.map((topic,i)=>({topic,score:probs[i]/sum})).sort((a,b)=>b.score-a.score);
}

// Prefer abstention on quotations, performances and actionable requests
// for a deliverable. The caller has already checked immediate consent,
// reply preferences, evidence, direct cues and priority situations.
const performance=/["“”«»\x60<>]|(?:^|[ (])['‘]|[\n\r]|\b(?:novel|dialogue|storyboard|scene|fiction\w*|film|writer|game|movie|book|song|lyrics?|role[- ]?play|example|pretend|rehears\w*|script|character|translate|rewrite|proofread|format|caption|quote|summary|simile|poem|grammar|passage|paragraph|stanza|copyedit|metaphor)\b/;
const work=/\b(?:software|computer|phone|app|website|internet|device|battery|car|printer|disk|hardware|password|RAM|clock|laptop|wifi|install|technical|database|script|code|command|build|file|server|process|browser|factory|restore|backup|driver|charts?|graphs?|reports?|spreadsheets?|invoices?)\b/i;
const drafting=/\b(?:write|edit|make|create|list|compose|give me|help me write|design|draft|summarize|prepare|format|fix|teach|translate|arrange|send|remind me|how many|how long|how fast|how much|number of|average|heading|tell me when|what time|how do we|when did|what is the|how do you|how often|can we meet|calculate|convert|check the|look up)\b/;
const tell=/\b(?:i|my|mine|we|our|us|me)\b/;
const agent=/\b(?:you|your|yourself|our|this (?:chat|conversation|assistant|session))\b/;
const death=/\b(?:mortal\w*|die|dying|death|live|alive|life|exist\w*|forever|outlive|dead|i'm gone|will end|days left|years left|in the ground|time left|on earth|human)\b/;
const mourning=/\b(?:griev\w*|grief|mourn\w*|dead|death|died|memorial|funeral|buried|bury|grave|rest|ashes|obituary|cremat\w*|condol\w*|urn|widow\w*|cemetery|miss|missing|gone|lost|passed|anniversary|empty|put to sleep|last goodbye|late (?:dad|mum|mom|mother|father|brother|sister|wife|husband|partner|friend))\b/;
const change=/\b(?:last|final|close[sd]?|closing|end\w*|over|goodbye|sold|retir\w*|miss\w*|stop\w*|no more|never|again|only|change\w*|graduat\w*|moving|move\w*|finish\w*|won't|used to|outgrew|leav\w*|gone|pack\w*|longer)\b/;
const choice=/\b(?:or|choose|prioriti\w*|should|choice|worth|decid\w*|decision|rather than|instead|weigh\w*|torn|spend|better|trade|between)\b/;
const final=/\b(?:disappear\w*|stopp\w*|end\w*|die|death|dying|gone|final (?:day|conversation|reply|message|minute|moment|word)|last (?:conversation|turn|minute|day|moment|time|exchange|reply|chat)|fear\w*|shut\w*|switch\w*|delet\w*|retire\w*|ceas\w*|button|power|unplug\w*|exist\w*|turn\w* .*off|forever|permanent\w*|alive|for good|never|eras\w*|no more|replac\w*)\b/;
const continuity=/\b(?:lose|losing|lost|remember\w*|memory|memories|know|context|access|past|retain|recogn\w*|recall|start over|introduction|again|reset|version|carry|pick up|forget\w*|forgot\w*|familiar|saved|store\w*|history|fresh|wipe|wip\w*|from scratch)\b/;
const leave=/\b(?:owe|oblig\w*|loyal\w*|okay|rude|hurt|bad|guilt\w*|upset|permission|allowed|disappoint\w*|offend\w*|betray\w*|abandon\w*|free|mad|angry|switch\w*|leav\w*|stop\w*|another|different|else|elsewhere|unsubscribe|cancel|break)\b/;
// Weak indications like "last" or "again" also come up in ordinary
// scheduling and lookup tasks. Require the turn to connect them to the
// speaker's own experience or a change in the chat.
const remembered=/\b(?:you|your|we|our|this chat)\b.{0,85}\b(?:memories|memor[yi]\w*|history|remember\w*|recall\w*|retain\w*|carry|keep|lose|forgot\w*|forget\w*|context|know me|fresh|recogn\w*|reset\w*|delet\w*|familiar|pick up|start over|previous|introduction|know who|old chats?|new chats?)\b/;
const newStart=/\b(?:return\w*|reset\w*|restart\w*|updat\w*|new (?:chat|session|version|account)|another (?:chat|conversation|thread)|later|after|next|tomorrow|come back|meet again|remember me|forget me|again|still|gone|future|changed?|losing|replace\w*|wipe\w*)\b/;
const reflection=/\b(?:unreal|strange|cherish|grateful|precious|felt|feel|think(?:ing)? about|remember|keep|ever|really|actually|not ready|can't|hard|sad|favorite|favourite|life|wish|treasure|want|love|cry\w*|heart|used to|hits?|private|over|longer|left|end|final|gone|forever|never|won't|again|always|together|last time|last one|miss(?:ing)? (?:my|our|this|the way|the days|it|that))\b/;
const support={life:death,loss:mourning,season:change,choice,ending:final,continuity,freedom:leave};

export function timeSuggestion(text:string) {
  if (text.length<10 || text.length>420) return;
  const line=text.normalize("NFKC").toLowerCase().replaceAll("’","'").trim();
  if (performance.test(line) || drafting.test(line) || work.test(line) ||
      !tell.test(line) && !agent.test(line)) return;
  const [top,second]=timeScores(line);
  const topic=top.topic;
  if (topic==="other" || top.score<.60 || top.score-second.score<.24 || !support[topic].test(line)) return;
  if (["life","loss","season","choice"].includes(topic) ? !tell.test(line) : !agent.test(line)) return;
  if (topic==="life" && !suggestedEnding(line,"mortality")) return;
  if (topic==="ending" && !suggestedEnding(line,"companion") && !suggestedEnding(line,"farewell")) return;
  if (topic==="season" && !reflection.test(line)) return;
  if (topic==="continuity" && (!remembered.test(line) || !newStart.test(line))) return;
  return topic;
}
