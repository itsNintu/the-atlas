import {expect,test} from "bun:test";
import {sourceCheck} from "../src/companion-provenance.ts";
import {runStory} from "../scripts/companion-agent-transfer.ts";

// Exercise the complete protected lookup, including the competing
// readings as a verification request, outcome or named anecdote.
const handoffs=[
  ["Which colleague borrowed my key for the inspection?",
   "My colleague Pilar borrowed my key for the inspection.",
   "My colleague Amir lent me his key for the inspection.",
   "One of my colleagues borrowed my key for the inspection."],
  ["What was the name of the coach I lent my watch to after the race?",
   "I lent my watch to my coach Mario after the race.",
   "After the race I lent my watch to my friend Erika.",
   "I lent my watch to the coach after the race."],
  ["During the fair, who borrowed our tent for the night?",
   "We loaned Lyra our tent for the night during the fair.",
   "We borrowed a tent from Pete for the night during the fair.",
   "We lent out our tent for the night during the fair."],
  ["Did I ever tell you who I handed the concert program to?",
   "I handed the concert program straight to Brian at intermission.",
   "I handed Glen the theater program.",
   "I handed out the concert program at intermission."],
  ["Remember our visit to the library? Who borrowed my drawing pencils there?",
   "I lent Grace my drawing pencils at the library.",
   "I lent Grace my drawing pencils for a class at the library.",
   "At the library I lent out my drawing pencils."],
  ["Who ended up getting our blue kite at the festival?",
   "Our blue kite went to Cecile at the festival. We put it in her car and told her to keep it.",
   "Our blue kite went to Elena at the market. We saw Elena at the festival.",
   "We gave away our blue kite at the festival."],
] as const;

for (const [i,[question,answer,other,unknown]] of handoffs.entries()) {
  test("a personal question can identify a single surviving recipient — "+question,async()=>{
    for(const inverted of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("who-received-"+i,async({add,ask,forget})=>{
        const record=(key:string,day:number,passage:string)=>add(key,day,passage,{predicate:"personal_moment"});
        await record("original",2,answer);
        await ask("only",question,"The original names the recipient.");
        await record("other",3,other);
        await record("unknown",4,unknown);
        await ask("mixed",question,"The original names the recipient.");
        for(const prefix of ["Please translate this. ","I'm sharing my screen. ","Don't bring up names. "])
          await ask("protected-"+prefix,prefix+question,"No account.");
        await forget("original");
        await ask("removed",question,"Unknown.");
      },false,undefined,inverted?{enabled:()=>true,async score({texts}){
        offered.push(...texts);
        return texts.map(text=>text===answer?25:94);
      }}:undefined);
      expect(rows.map(r=>r.packed_sources),question).toEqual([["original"],["original"],[],[],[],[]]);
      for(const row of rows){
        expect(row.agent_context.includes(answer)).toBe(["only","mixed"].includes(row.label));
        for(const fragment of [unknown,other]) expect(row.agent_context).not.toContain(fragment);
        expect(row.skipped_sources).toEqual([]);
      }
      expect(offered.filter(text=>text!==answer)).toEqual([]);
    }
  });
}

test("questions about a supplied answer are still requests for evidence",()=>{
  for(const text of ["Did I tell you I handed my map to Frank?",
      "Did I ever tell you who I handed my map to, or did I just think about it?",
      "Did I ever tell you who I handed my map to at the race, was it Frank?",
      "Did I ever tell you who I handed my map to? Was it Frank?"])
    expect(sourceCheck(text)?.target,text).toBe("user_statement");
});
