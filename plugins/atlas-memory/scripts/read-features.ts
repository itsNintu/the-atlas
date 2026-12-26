// Shared by training and the local read filter. Groups support novel
// combinations, while the original words preserve uses such as "no one".
const groups = [
  "don't dont never without refrain avoid stop skip no neither nothing not none zero shouldn't can't mustn't",
  "limited solely only simply just strictly exclusively entirely purely alone merely independent independently exactly",
  "ignore disregard exclude avoid omit forget leave set drop sidestep skip spare separate suspend bypass block put",
  "use using consult check read look peek refer referring access draw drawing take reach dig search bringing bring fetch borrow pull lean rely tap consulting touching mention factor consider include digging",
  "past old saved earlier stored previous other prior existing formerly shared personal private remembered retained first previously last archive historical older outside",
  "history memories knowledge memory recall profile backstory records record background notebook notes archive data atlas database context info information details impressions facts circumstances backscroll",
  "conversation conversations discussion discussions sessions session thread threads exchange exchanges turns time meetings chats chat prompts questions dialogue talks interactions correspondence answers replies messages",
  "know knew learned learnt seen discussed remembered remember recall heard shared told said talked picked revealed mentioned",
  "new clean blank empty fresh cold strangers stranger reset first standalone separate start scratch clear anew independent",
  "this here these present current now today below front latest alone local above",
  "message reply chat question turn words text prompt thread page window conversation paragraph part statement input exchange sentence request bit",
  "me i my mine i've i'm myself i'd",
  "you your you've you're yourself you'd",
  "we us our we're we've",
  "answer respond tell give work treat handle act help stick keep reply consider judge approach write say take advice opinion view perspective focus base limit",
  "from with in beyond of to outside on into at about by for before back through above against",
  "what whatever everything anything things it that",
  "please honestly could can would prefer want like appreciate rather need asking must should i'd mind",
  "said says told example asked pretend line roleplay role script story scene character translate translation quote phrase means mean explain rewrite repeat might wrote quotation describe",
  "if unless would suppose were might imagine could hypothetically",
  "how what where which was do should why when did will are is have who does",
  "textbook homework computer device ram file program report software storage code history assignment command hardware book document presentation lesson spreadsheet school folder article image password card database browser key function exercise novel project chart table",
];
const classes=new Map<string,string[]>();
for (const [i,g] of groups.entries()) for (const word of new Set(g.split(" "))) {
  classes.set(word,[...(classes.get(word)??[]),"@"+i]);
}

export function readFeatures(s:string) {
  const tokens=s.match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
  const words=new Set<string>();
  const seen=new Set<string>();
  let previous=["^"];
  for (const w of tokens) {
    const group=classes.get(w)??[];
    words.add(w);
    for (const a of previous) words.add(a+" "+w);
    for (const c of group) {
      words.add(c);
      for (const a of previous) words.add(a+" "+c);
      for (const a of seen) words.add(a+"~"+c);
    }
    previous=[w,...group];
    for (const c of group) seen.add(c);
  }
  for (const a of previous) words.add(a+" $");
  return words;
}
