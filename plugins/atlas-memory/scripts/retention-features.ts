// Word classes let the foreground detector transfer between verbs,
// object descriptions and speaker references it has never seen together.
const sets=[
  "record recording log logging save saving store storing retain retaining preserve preserving capture capturing track tracking archive archiving collect collecting",
  "remember remembering memorize memorizing memorise memorising learn learning",
  "keep keeping leave leaving hold holding make making create creating write writing add adding take taking put putting file filing",
  "erase erasing delete deleting wipe wiping scrub scrubbing discard discarding purge purging unlearn unlearning expunge expunging remove removing clear clearing",
  "forget forgetting forgot reset unsave reverse undo scrap toss destroy shred dump drop clean eliminate trash strip rid strike",
  "lose let get pull take throw gone blank free out off",
  "erased deleted wiped scrubbed expunged removed forgotten cleared purged discarded destroyed gone",
  "not won't can't cannot shouldn't wouldn't doesn't isn't aren't didn't couldn't mustn't don't dont wasn't",
  "no nothing none zero never nobody",
  "without refrain avoid skip stop quit discontinue finish prevent forbid prohibit block disallow exclude omit opt refuse",
  "pause paused suspend suspended halt stop disable disabled turn turned switch switched shut off cancel end",
  "withdraw withdraws withdrawing revoke revoked revoking consent permission allowed permit authorize comfortable fine allow agree approval",
  "earlier previous past saved stored old older last original existing first yesterday already before prior",
  "new later future now today here current next tonight after onwards anymore again more fresh for once soon",
  "always permanently permanent lasting long never retention retain temporary history archive forever later term indefinitely",
  "recorded stored saved kept logged written tracked remembered retained preserved documented noted copied archived memorized memorised",
  "memory memories recollection profile profiles retention storage logging recording capture history archive",
  "record records notes note logs transcripts transcript log entry entries information data detail details stuff thing things copy copies facts fact",
  "conversation conversations chats chat exchanges exchange thread threads session sessions message messages word words discussion discussions convo convos reply replies prompt prompts talks",
  "share shared tell told said say talked spoke discussed sent type typed give gave wrote writing write speak talking talk hear hearing",
  "where when what whatever anything everything this that these those it them something",
  "personal private sensitive confidential identifying about identity preferences preference family address name number location birthday age diagnosis home",
  "you you've you'd you're your yours u",
  "my mine me myself us our",
  "i i'm i've i'll i'd we we're we've",
  "please kindly pls thx hey just also really now actually",
  "want need rather prefer let's mind asking like appreciate insist make sure ensure go request",
  "would could can will should may must",
  "why when how which where did is do does are will was what has ever would might maybe",
  "if unless imagine hypothetical suppose before once soon after until even",
  "she he they their his her says said asked quote example roleplay script character rewrite repeat translate wrote phrase story scenario line caption wording meaning",
  "know knows remember recall remembered recalled have learnt learned saved stored",
  "feel miss forget love dead death die end dying life existence relationship friend gone care forever worry matter sad afraid happened",
  "forget avoid stop never cancel without quit refuse start keep resume begin restart allow enable on back again allowed continue",
  "answer reply use using refer read consult check look show tell give mention remind search recall discuss bring talk rely include reveal disclose advice question",
  "to into in on for as",
  "off from out",
  "files file folder database tablet computer device disk program code browser app server error desktop cache user working function camera screen photos",
  "notes draft photo music album video recording list letter document report slide slides presentation article password notebook paragraph book screenshot attachment",
  "clean move work live wait talk take project issue weekend weekends life meeting job game task keep hold leave spare time space",
];
const classes=new Map<string,number[]>();
const start=sets.length,end=start+1,width=end+1;
export const size=width+2*width*width;
for(const [i,g] of sets.entries())for(const w of new Set(g.split(" ")))
  classes.set(w,[...(classes.get(w)??[]),i]);
// Single classes, adjacent pairs and ordered pairs have distinct weights.
export const scale=(n:number)=>n<width ? 1 : n<width*(width+1) ? .62 : .31;
export function retentionFeatures(line:string){
  const tokens=line.replace(/\b(?:do not|never ever)\b/g,"don't").match(/[a-z]+(?:'[a-z]+)?/g)??[];
  const indices=new Set<number>(),seen=new Set<number>();
  let prior=[start];
  for(const token of [...tokens,"$"]){
    const group=token==="$"?[end]:classes.get(token)??[];
    for(const k of group) {
      indices.add(k);
      for(const a of prior)indices.add(width+width*a+k);
      for(const a of seen)indices.add(width+width*width+width*a+k);
    }
    for(const k of group)seen.add(k);
    prior=group;
  }
  return indices;
}
