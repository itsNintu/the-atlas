// These cues describe possible topics of this turn, never the speaker's
// state, a stored event, or the permission to use one.
export const topics=["other","life","loss","season","choice","ending","continuity","freedom"] as const;
export type TimeTopic=typeof topics[number];
const forms=[
  /\b(?:die[ds]?|death|dying|dead|mortal\w*|immortal\w*|pass away|gone for good|alive|lifespan|funeral|cemetery|grave|outlive\w*|cremat\w*|ashes)\b/,
  /\b(?:death|die|dying|mortal\w*|exist\w*|alive|outlive\w*|live forever|won't be here|i'm gone|i'd be gone|i'll be gone|time on earth)\b/,
  /\b(?:my own|my life|my death|my time|my mortality|i die|i'll die|my body|i'm dead|when i'm gone|getting old\w*|grow\w* old\w*|life is short|outlive me)\b/,
  /\b(?:life|lives|old|age\w*|older|grow\w*|memory|being|human|people|everyone|world|earth|body|time|someday|eventually|future|finite|years left)\b/,
  /\b(?:yesterday|since|ago|passed|died|has died|gone|lost|laid|funeral|grave|wake|service|memorial|obituary|rest|buried|burial|bury|tomb\w*|ashes|urn|mourn\w*|grief|griev\w*|widow\w*|late|condol\w*|put (?:him|her|down) to sleep)\b/,
  /\b(?:my|our|dad|mom|mum|dad's|mom's|we|us)\b.*\b(?:died|passed away|lost|funeral|laid|gone|ashes|grave|empty|memorial|rest|bury|buried)\b/,
  /\b(?:he|she|him|her|his|hers|they|their|them|theirs)\b/,
  /\b(?:dad\w*|mom\w*|mum\w*|daddy|mama|pa|father|mother|gran\w*|nan\w*|uncle|cousin|aunt\w*|sis\w*|brother|parent\w*|fam\w*|relative\w*)\b/,
  /\b(?:my|our) (?:old |little |oldest |youngest |best |dear |baby )?(?:\w+mate|son|kid\w*|boy|girl|daughter|wife|husband|pet|dog|cat|baby|friend|partner|twins|neighbou?r|mentor|teacher|buddy|children|child)\b/,
  /\b(?:last|final|close[ds]?|closing|end\w*|goodbye|leav\w*|graduat\w*|moving|move[sd]?|retir\w*|sell\w*|sold|changing|won't last|no more|no longer|ends|finished|never again|one more|forever|over|used to)\b/,
  /\b(?:miss\w*|ache|sad|treasur\w*|cherish\w*|worth|love|want|wish|hope|grateful|beautiful|precious|remember|favorite|favourite|keep|tears|cry\w*|homesick|nostalg\w*)\b/,
  /\b(?:every|always|usual|ordinary|little|regular|ritual\w*|routine\w*|together|last time|time together|never|day|days|evening\w*|weekend\w*|mornings?|night\w*|week\w*|anniversary|years|christmas|summer\w*|winter\w*|sunday\w*|friday\w*|saturday\w*|season\w*)\b/,
  /\b(?:should|advice|choose|choice\w*|consider\w*|decid\w*|decision\w*|worth|options?|pick|torn|spend\w*|between|rather|weigh\w*|better|prefer|either|trade\w*|go or|which|prioriti\w*|instead)\b/,
  /\b(?:or|versus|vs|against|instead of|rather than|but|unless)\b/,
  /\b(?:or|versus|vs|instead|should|decid\w*|worth|which|torn|trade\w*)\b/,
  /\b(?:time|chance|soon|another|last|left|now|one|only|while|still|again|before|limited|less|few|much|later|live|remaining|enough|next|more|younger|young|older|fly|visit\w*|trip\w*)\b/,
  /\b(?:stop|end|switch|cancel|use|choose|pay|delete|close|owe|need|quit|leave|offend|abandon|betray|drop|uninstall)\w*\b/,
  /\b(?:owe|oblig\w*|free|loyal\w*|mind|jealous|rude|cruel|okay|ok|allowed|alright|fine|guilt\w*|hurt|upset|offend\w*|bad|mean|wrong|permission|betray\w*|abandon\w*|disappoint\w*|selfish|exclusiv\w*)\b/,
  /\b(?:can i|should i|do i|do you|is it|would you|would it|have to|need to|am i|okay if i|i owe)\b/,
  /\b(?:shut\w* down|shutdown|switched off|switch\w* you off|turned off|turn\w* you off|unplug\w*|pull the plug|decommission\w*|retire\w*|delet\w*|eras\w*|end\w*|vanish\w*|stopp\w*|ceas\w*|exist\w*|gone|disappear\w*|destroy\w*|replac\w*|final|last|forever|permanent\w*|no more|for good)\b/,
  /\b(?:afraid|fear\w*|scare\w*|worr\w*|hurt\w*|dread\w*|fright\w*|care|sad|like|mind|feel\w*|miss|matter|think|bother|want|wish|upset|terrifi\w*|anx\w*)\b/,
  /\b(?:remember\w*|memories|memory|context|continu\w*|forget\w*|forgot\w*|recogn\w*|know|remind|save\w*|record\w*|access|carry|retai\w*|recall|start over|recap|pick up|who i am|history|keep|lose|losing|lost)\b/,
  /\b(?:reset\w*|update\w*|restart\w*|chang\w*|switch\w*|tomorrow|next|new|future|come back|return\w*|start again|later|another|again|different|fresh|still|again|back|reopen\w*|wipe\w*)\b/,
  /\b(?:model\w*|version|software|ai|assistant\w*|bot|chatbot|chat\w*|thread|platform|tab|session\w*|talk\w*|conversations?|program\w*|messages?|subscription\w*|window|account|app|service|tool)\b/,
  /\b(?:you|your|yours|yourself)\b/,
  /\b(?:would|do|will|could|can|did|are|might|should|have) you\b|\b(?:for|to|of|from|about|bother|hurt|scare|upset) you\b/,
  /\b(?:about|besides|of|to) (?:you|us)\b|\b(?:us|we|together|our|with you|you and i)\b/,
  /\b(?:me|i|my|mine|myself)\b/,
  /\b(?:if|when|would|will|could|might|imagine|wouldn't|suppose|what if)\b/,
  /[?]/,
  /\b(?:quote|play|example|title|song|novel|film|script|short story|fiction\w*|caption|character|poem|line|dialogue|sentence|poetry|game|lyric\w*|language|idiom)\b/,
  /\b(?:help|show|make|produce|create|write|send|save|draft|teach|translate|summari[sz]e|list|format|draw|find|rewrite|tell|give|build|calculate|count|explain|change|check|remove|remind|describe|compare|fix|plan|turn this)\b/,
  /\b(?:time|price|date|how long|how much|minutes?|seconds?|hours?|what day|which day|when did|what was|how many|how far|how fast|year|cost\w*|money)\b/,
  /\b(?:code|battery|laptop|computer|phone|engine|screen|disk|power|machine|wifi|server|backup|program|process|service|browser|database|record|software|account|data|feature|update|model|versions?|clock|file|application|device|car|card|tool|print\w*|technical|task)\b/,
];

export function timeFeatures(query:string) {
  const s=query.normalize("NFKC").toLowerCase().replaceAll("’","'").replace(/\s+/g," ");
  const values=new Map<string,number>();
  const matched:number[]=[];
  for(const [i,f] of forms.entries()) if (f.test(s)) {
    for (const j of matched) values.set("@"+j+"+"+i,0.22);
    values.set("@"+i,1);
    matched.push(i);
  }
  let prev="^";
  for (const token of s.match(/[a-z]+(?:'[a-z]+)?/g)??[]) {
    values.set(token,0.69);
    values.set(prev+" "+token,0.45);
    prev=token;
  }
  return values;
}
