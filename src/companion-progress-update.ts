import { queryTerms } from "./memory-index.ts";
import { verbRoot } from "./companion-bindings.ts";
import { normalizeVoice } from "./companion-contract.ts";

// This comparison can only veto a suggestion. A later report can name
// just the unfinished part ("the handles"), or retire it without
// naming anything. A shared verb with another object is a weak link.
export const stem=(word:string)=>verbRoot(word.replace(/^un(?=[a-z]{3,}(?:ed|ing)$)/,""))
  .replace(/^([a-z]{2}[^aeiou])e$/,"$1").replace(/([bdgkm])\1$/,"$1")
  .replace(/^zipper$/,"zip");
export const common=(words:string)=>new Set(words.split(" ").map(stem));
const routine=common("just only already still now there our yet again new old yesterday today first last next after before " +
  "tomorrow until through finally step project part work need finish start plan complete done want make put come leave get take " +
  "give time one two three out from add must more middle halfway final then pause all any some both either each every other " +
  "another most everything thing idea but onto into together ready without over");
export const projectTerms=(line:string)=>queryTerms(line.replace(/\b\w+n't\b/g,"not")).map(stem)
  .filter(w=>w.length>=3 && !routine.has(w));

const action=/^(?:i|we)(?:'ve|'m|'re| have| am| are| had to)? (?:also |finally |already |just |not )?([a-z]+) (.+)$/;
// An attributive demonstrative ("I finished that novel") introduces
// another candidate object. “I finished that” leaves its target open.
const reference=/\b(?:it|them)\b|\b(?:this|that|those|these)(?=$|,|'| (?:all|already|now|later|today|tomorrow|yesterday|any ?more|again|too|one|once|aside|alone|away|down|out|off|up|on|at|in|to|for|until|before|after|through|with|from|can|will|would|was|were|is|are|turned|finished|done)\b)|\b(?:this|that|the|my|our) (?:whole |little |last |remaining |final )?(?:project|task|plan|idea|job|bit|rest|part|step|thing)(?! (?:of|for|on|with|to)\b)\b/;
export const status=/\b(?:complete|completed|done|finished|called off|already did|instead|dropped|g(?:ave|iven) up|cancell?ed|abandoned|never mind|changed my mind|no longer|replaced|stopped|quit|scrapped|retracted|correction|mistake|wrong|on hold|on pause|break|through with|over|off the table|wrapped up|lost interest|not doing|wait|works?|worked|sorted|enough|left to do|got there|walked away|different plan|leave things|turned out|on the back burner|off (?:my|our|the) list)\b/;
const generic=common("since weekend dusted sorted nothing anything else bit job whole rest matter care task list remaining myself hour day " +
  "week month year morning tonight completely right wrong hold early late enough wrap against stop quit never mind abandon " +
  "cancel forget change away decide differently different lost interest walk drop off not got given totally being here");
const openingWord=/^(?:(?:well|so|anyway|okay|actually|finally|oh),?|[a-z]+ly,) /;
const generalEnd=/^(?:(?:i|we)(?:'ve| have)? (?:just |finally |already )?)?(?:moved on|that's that|got over the line|(?:all )?(?:finished|stopped|done) (?:before|after) (?:breakfast|lunch|dinner|work|noon|midnight))$/;
const incidental=/^(?:(?:i|we) (?:(?:finally )?made it (?:home|to|back)|(?:like|love|hate) it (?:when|if)|(?:think|hope|bet) it (?:will|is|might|can|could))|it took (?:me|us))\b/;

// “I bought a chair and assembled it” has a local referent. Keep any
// other evidence in the same sentence.
function localObject(line:string) {
  const pair=/^(.+?) (?:and|but|when|if|while|before|after|until) (?:\w+ ){0,2}(?:it|them)\b/.exec(line);
  if (!pair || reference.test(pair[1])) return line;
  const object=action.exec(pair[1])?.[2];
  return object && projectTerms(object).length ? pair[1]+line.slice(pair[0].length) : line;
}

// A correction about all the work or a deliberate end to it can
// retire a suggestion without repeating any words from the plan.
const noMore=[
  /^never ?mind$/,
  /^(?:the|that|this|my|our) (?:whole )?(?:project|plan|task) (?:is|was) (?:off|(?:just )?for show)(?: now| after all)?$/,
  /^(?:i|we)(?:'ve| have)? (?:just |finally )?(?:changed (?:my|our|the) plans?|moved on to (?:something else|another project|other work))$/,
  /^(?:forget|drop|cancel|never mind|set aside) (?:that|the|this|our|my) (?:whole )?(?:project|idea|plan|task|job)$/,
  /^(?:it|that|this) was (?:all |just )?a lie$/,
  /^(?:it|that|this) (?:was all made up|didn't happen|was never true)|^none of (?:that|this|it) (?:was|is|ever) (?:true|real|happened)$/,
  /^(?:i|we) (?:won't|will not|can't|cannot) (?:continue|go on|do (?:any(?:thing)? more|another thing)|finish (?:this|anything)|keep going)(?: now| with (?:it|this|that))?$/,
  /\b(?:finished|completed|quit|gave up|done with|abandon(?:ed|ing)?|cancell?(?:ed|ing)?|scrap(?:ped|ping)?|stop(?:ped|ping)?(?: working on)?|called off|dropped|put aside) (?:everything(?: except|\b$)|all (?:of )?(?:(?:the|my|our|these|those) )?(?:unfinished |other |current |old |ongoing )?(?:projects|work|tasks|plans|jobs|stuff)|every (?:project|job|task|plan))\b/,
];
const correction=/^(?:(?:i|we)(?:'ve| have)? (?:just |only |finally )?)?(?:joking|misremembered|was (?:only |just )?(?:pretending|kidding|joking|mistaken|wrong)|(?:decided|agreed) to (?:stop|move on)|have a new plan|moved on|got the whole (?:lot|thing) done)$/;
const weather=/\bit (?:was|is|will be|started|kept|had been|looks) (?:really |very |a little )?(?:nice|raining|sunny|wet|late|cold|hot|snowing|warm|windy|pouring|dark|daylight)\b/;
const updateWord=/\b(?:couldn't|wouldn't|can't|won't|haven't|still|no longer|not yet|instead|after all|never|gave up|managed|stopped|work(?:ed|ing)? on|turn(?:s|ed) out|dropped|donated|sold|sent|gave|lost|broke|misplaced|threw|put|decided|forget|forgot|changed|failed|repair\w*|fix\w*|made|used|tried|finished|doubt|unsure|abandon\w*)\b/;
// The same adjective in two complete noun phrases can describe
// entirely different work. Ignore that overlap only when the nouns
// identify distinct kinds of object. Unknown objects, interchangeable
// names, parts and unqualified references still count as updates.
const objects=[
  "lamp light lantern torch", "frame picture portrait painting print", "box chest trunk cabinet",
  "shelf bookcase cupboard wardrobe", "desk table bench counter", "seat chair stool sofa couch",
  "mat rug carpet cushion", "ladder step", "kite plane airplane aeroplane glider",
  "car van truck bus bicycle bike scooter motorcycle", "boat ship canoe kayak",
  "house bridge shed garage building", "door window shutter gate", "kettle teapot pot pan",
  "bottle jar can mug cup glass", "bowl plate dish tray", "vase planter basket",
  "ring necklace bracelet brooch", "jacket coat overcoat dress suit sweater shirt uniform",
  "hat cap scarf glove", "shoe boot sandal", "bag backpack purse", "flower tree plant",
  "stove oven cooker refrigerator", "tile brick", "knife fork spoon", "book album notebook",
].flatMap((group,i)=>group.split(" ").map(word=>[word,i] as const));
export const objectGroup=new Map(objects);
const qualified=/\b(?:the|our|my|an?) ([a-z-]+) ([a-z]+)(?=$|[,;.!]| (?:is|was|has|now|this|today|yesterday|tomorrow|last|and|but|before|after|in|on|at|for|with|to)\b)/;
function description(line:string) {
  const pair=qualified.exec(line);
  if (!pair || /\b(?:new|other|another|different|next|replacement|same|final|last|instead|changed|now|switched|decided)\b/.test(line)) return;
  const kind=objectGroup.get(pair[2]);
  const rest=line.slice(0,pair.index)+" "+line.slice(pair.index+pair[0].length);
  if (kind!==undefined && !rest.split(/\W+/).includes(pair[1])) return {word:stem(pair[1]),kind};
}

export const component=/\b(?:sides?|backs?|bottom|front|legs?|edges?|top|collar|cuffs?|border|hem|door|base|corners?|buttons?|sleeves?|seams?|handles?|hinges?|lids?|covers?|lining|wires?|frame|switch|screen|wheels?|roof|glass|rim|fuse|plug|strings?|knob|step|introduction|ending|conclusion|title|chorus|labels?|names?|tiles?|costumes?|tapestry|diorama|sampler|straps?)\b/;

// A named question can identify two distinct works of the same kind.
// Require incompatible details on the same noun, and a complete
// action with exactly one explicit destination. “My old table” and
// “the oak table” can still mean the same thing. So can a new color.
const contrast=[
  "oak walnut cherry birch maple pine cedar ash mahogany teak elm beech spruce",
  "silver gold brass bronze copper steel iron tin", "wool linen leather silk cotton velvet denim",
  "north south east west", "indoor outdoor", "acoustic electric", "bedroom kitchen bathroom",
].map(words=>new Set(words.split(" ")));
const simpleAction=/^(?:i|we)(?:'ve| have|'m| am|'re| are)? (?:just |already |still |finally )?(?:need to |have to |plan to |want to )?(?:[a-z]+(?:ed|ing)|cut|put|made|built|wrote|read|done|got|sew|write|paint|fix|fit|replace|polish|sand|attach|trim|install|adjust|add)(?: [a-z]+ing)? (?:on )?$/;
const toolPart=/^(.+? )(?:the|my|our|an?) ([a-z-]+(?: [a-z-]+)?) (?:of|on|in|to|onto|into|for) $/;
function otherWork(topic:string|undefined,original:string) {
  if (!topic || !original.includes(" "+topic)) return;
  const [detail,noun,...rest]=topic.split(" ");
  if (!noun || rest.length || !/^[a-z]+$/.test(noun)) return;
  const group=contrast.find(g=>g.has(detail));
  if (!group) return;
  const end=new RegExp("\\b(?:the|my|our|an?) ([a-z]+) "+noun+"(?:(?:'s)? ("+component.source+
    "))?(?: in (?:my|our|the) [a-z]+| yesterday| today| last night)?$");
  return (line:string)=>{
    const match=end.exec(line);
    if (!match || match[1]===detail || !group.has(match[1])) return false;
    const prefix=line.slice(0,match.index);
    if (simpleAction.test(prefix)) return true;
    if (match[2]) return false;
    const part=toolPart.exec(prefix);
    return !!part && simpleAction.test(part[1]) && !part[2].split(" ").some(w=>w===noun || w===detail);
  };
}

export function progressChange(passage:string,topic?:string) {
  const original=normalizeVoice(passage);
  const identity=description(original), unrelated=otherWork(topic,original);
  const earlier=original.split(/[.!?;]+/).flatMap(projectTerms);
  // A destructive change to the whole work area can invalidate work
  // on it without repeating the name of a plant or garden.
  const planted=/\b(?:plant(?:ing|ed)?|garden|flowerbed|seedlings?)\b/.test(original);
  return (later:string)=>normalizeVoice(later).split(/[.!?;]+ */).some((part,i)=>{
    const line=localObject(part.replace(openingWord,"")
      .replace(/^(?:i|we)(?:'ve| have) done it again,? (?=(?:i|we)\b)/,"")
      .replace(/, (?:thanks|thank you)$/,""));
    if (generalEnd.test(line) || correction.test(line) || noMore.some(r=>r.test(line)) ||
        planted && /\b(?:tore out|dug up|paved over|pulled up|ripped out|removed|cleared) (?:the|our|my) (?:raised |garden )?(?:bed|plot|patch|crop|plant)s?\b/.test(line)) return true;
    const ref=!incidental.test(line) && reference.test(line.replace(weather,""));
    if (ref && /^(?:i|we|let's)\b/.test(line) && (i===0 || status.test(line) || updateWord.test(line))) return true;
    if (!ref && unrelated?.(line)) return false;
    const words=projectTerms(line);
    const verb=action.exec(line);
    const skip=verb && projectTerms(verb[2]).length ? stem(verb[1]) : undefined;
    const subject=identity && words.includes(identity.word) ? description(line) : undefined;
    const qualifier=identity && subject && identity.kind!==subject.kind && identity.word===subject.word ? subject.word : undefined;
    if (words.some(w=>w!==skip && w!==qualifier && earlier.some(p=>p===w ||
        p.length>=4 && w.length>=4 && (p.startsWith(w) || w.startsWith(p))))) return true;
    return status.test(line) && (ref && /^(?:it|this|that|those|these)\b/.test(line) ||
      !/\b(?:at|from) work\b/.test(line) && words.every(w=>generic.has(w)));
  });
}

// A note about where an object is kept can repeat the whole project
// name without updating the work. Require a whole, unqualified storage
// assertion. A place can settle a task about placing or finding it, and
// a new description such as “the painted bike” may report completion.
const placementTask=/\b(?:put(?:ting)?|plac(?:e|ing)|stor(?:ing|e|age)|mov(?:e|ing)|tak(?:e|ing)|send|deliver|ship|return|give|find|look for|locat\w*|pick up|collect|fetch|hang|install|mount|display|keep|hide|pack|carry|transport|affix)\b/;
const staticPlace=/^(?:(?:i|we) (?:(?:usually|always) )?(?:keep|store) ([\p{L}\p{M} '-]{2,65})|([\p{L}\p{M} '-]{2,75}) (?:is|are|sits?|stays?|lives?|rests?|hangs?)(?: (?:stored|kept|located))?) (?:in|inside|at|on|under|above|behind|by|beside|near|below|next to) ([\p{L}\p{M} '\d-]{2,75})$/u;
const storage=/\b(?:shelf|shelves|cabinet|cupboard|closet|rack|box|drawer|basket|case|bench|workbench|desk|table|counter|shed|studio|workshop|garage|attic|loft|bookshelf|room|kitchen|bedroom|locker|pantry|bag|suitcase|backpack|basement|cellar|wall|hook|peg|floor|toolbox|cupboards|drawers|tray|cart|tote|organizer|windowsill|hall|shelf unit|bookcase|mantel|closet door|garage door|hallway|lounge|workroom|sitting room|office|corner|countertop|worktop|supply bin)(?: [a-z0-9]{1,3})?$/;
const supplies="(?:tools?|materials?|supplies|parts|equipment|patterns?|blueprints?|templates?|sketches|pencils?|brushes?|plans?|notes)";
const accessoryName=new RegExp("^(?:"+supplies+" for (?:my |our |the )?(.+)|(.+) "+supplies+")$");
export function storageNote(goal:string,excerpt:string) {
  const note=normalizeVoice(excerpt).replace(/[.!]$/,"");
  const item=staticPlace.exec(note);
  if (!item || status.test(note) || !storage.test(item[3]) ||
      /\b(?:and|or|but|now|finally|after|before|since|once|last|new|ready|broken|newly|not|never|instead|no longer|freshly|pieces?|trash|garbage|dump|recycling|for sale|loan|on display|in place)\b/.test(note)) return false;
  const plan=normalizeVoice(goal);
  const name=(item[1]??item[2]).replace(/^(?:my|our|the|a|an) /,"");
  if (placementTask.test(plan)) return false;
  const original=" "+plan.replace(/[,.!;]+/g," ")+" ";
  if (original.includes(" "+name+" ")) return true;
  // Tools kept with an unfinished object are not a fresh result.
  // A new adjective describing the object itself may be just that.
  const accessory=accessoryName.exec(name);
  return !!accessory && original.includes(" "+(accessory[1]??accessory[2])+" ");
}
