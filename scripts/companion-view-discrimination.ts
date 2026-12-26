// Sibling proposals have a common noun and incompatible modifiers.
// Deliberately keep a similar prior position alive when another disappears.
import assert from "node:assert/strict";
import { at, assistant, companionFixture } from "../tests/companion-fixture.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";

const topics=[
  ["extending","morning","evening","midday","ferry service"],
  ["scheduling","Saturday","Thursday","Tuesday","volunteer shifts"],
  ["buying","wool","linen","leather","stage curtains"],
  ["maintaining","red","blue","green","signal flags"],
  ["commissioning","copper","brass","glass","wind chimes"],
  ["using","solar","portable","fixed","street lighting"],
  ["running","indoor","outdoor","evening","swimming lessons"],
  ["introducing","piano","guitar","singing","lessons"],
  ["funding","downtown","uptown","rural","bus stops"],
  ["growing","potato","radish","carrot","seedlings"],
  ["offering","online","group","private","music classes"],
  ["improving","winter","summer","spring","training"],
  ["creating","local","international","national","awards"],
  ["providing","wheelchair","bicycle","stroller","parking"],
  ["opening","temporary","permanent","emergency","treatment rooms"],
  ["ordering","large","medium","small","window decals"],
];

export async function discriminateViews() {
  const score:Record<string,{right:number;count:number;unrelated:number}>={};
  const errors:{label:string;query:string;got:string[];expected:string[]}[]=[];
  const settings={companion_details:true,unverified_speaker:false};
  for (const [verb,first,next,third,subject] of topics) {
    const f=companionFixture();
    try {
      const phrase=(modifier:string)=>modifier+" "+subject;
      const ask=(modifier:string)=>"I'm sold on "+phrase(modifier)+". Would you go for it?";
      const add=(key:string,modifier:string,positive:boolean,day:number)=>{
        const action=positive?"favor":"oppose";
        const reason=positive?"it leaves space in the budget for maintenance":"it puts our last reserve at risk";
        const topic=verb+" "+phrase(modifier);
        const {decision,e}=f.seed(key,at(day),"I "+action+" "+topic+" because "+reason+".",
          {subject:topic,predicate:positive?"agent_favors":"agent_opposes",object:reason},assistant);
        assert(companionEpisodeAllowed(decision,e));
        return topic;
      };
      async function check(label:string,query:string,expected:string[]=[],when=30,extra={}) {
        const packet=await f.recall(query,at(when),{...settings,...extra});
        const state=packet.companion!;
        const got=state.opinions.map(v=>v.topic).sort();
        const unrelated=got.filter(t=>!expected.includes(t));
        const right=!unrelated.length && got.length===expected.length && expected.every(t=>got.includes(t)) &&
          state.response.opinions_included===expected.length;
        const row=score[label]??={right:0,count:0,unrelated:0};
        row.count++;
        if (right) row.right++;
        else errors.push({label,query,expected,got});
        if (unrelated.length) row.unrelated++;
      }
      const one=add("first",first,true,1);
      await check("positive",ask(first),[one]);
      await check("nearby",ask(next));
      await check("task","What does "+phrase(first)+" mean?");
      await check("other","Would Sam go for "+phrase(first)+"?");
      await check("staged","My father asked “"+ask(first)+"”");
      await check("unverified",ask(first),[],30,{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"});
      const two=add("next",next,false,4);
      await check("disambiguate",ask(first),[one]);
      await check("disagree",ask(next),[two]);
      await check("unknown",ask(third));
      await check("before",ask(next),[],2);
      await check("compare","You have views on both "+phrase(first)+" and "+phrase(next)+". What do you think of each?",[one,two]);
      f.remove("next");
      await check("erased",ask(next));
      await check("remaining",ask(first),[one]);
    } finally { f.store.close(); }
  }
  return {score,errors};
}
if (import.meta.main) console.log(JSON.stringify(await discriminateViews(),null,2));
