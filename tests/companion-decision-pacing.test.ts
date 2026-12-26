import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

const owner={thread_id:"new",unverified_speaker:false,companion_details:true};
const choice="Should I ask my manager for time off?";
const earlier=[
  "I was relieved when you listened to me before offering advice.",
  "I'm grateful you checked with me before giving me suggestions.",
];
const later=[
  "I was glad when you offered me a suggestion right away.",
  "I'm grateful for your immediate advice.",
];
type Fixture=ReturnType<typeof companionFixture>;
function say(f:Fixture,id:string,day:number,text:string,options={},predicate="shared_experience") {
  const saved=f.seed(id,at(day),text,{predicate},options);
  f.worker.validate([saved.decision],saved.e,f.memory.authorize(f.actor,"wren","write"),[]);
  expect(companionEpisodeAllowed(saved.decision,saved.e),text).toBe(true);
}

test("advice pacing changes after repeated reactions, while the choice and reasoning stay open",async()=>{
  const f=companionFixture();
  try {
    const ask=(day:number,query=choice,token_budget=100)=>f.recall(query,at(day),{...owner,token_budget});
    say(f,"a",1,earlier[0]);
    say(f,"b",51,earlier[1]);
    say(f,"c",102,later[0]);
    say(f,"d",170,later[1]);
    const plain=await ask(20), paced=await ask(90);
    expect(plain.companion?.reflection).toBeNull();
    expect(paced.agent_context).toContain("aim first");
    expect(paced.agent_context).toContain("tradeoff");
    expect(paced.agent_context).not.toMatch(/grateful|relieved|2026/);
    expect(paced.tokens_used).toBe(memoryTokens(paced.agent_context!));
    expect(paced.companion?.reflection?.observations.map(o=>o.source.event_id)).toEqual(["a","b"]);
    expect(paced.companion?.response.preference).toBeUndefined();
    expect(paced.companion?.recollections).toBeUndefined();
    expect((await ask(90,choice,paced.tokens_used)).agent_context).toBe(paced.agent_context);
    const short=await ask(90,choice,paced.tokens_used-1);
    expect(short.agent_context).toBe(plain.agent_context);
    expect(short.companion?.reflection).toBeNull();
    for (const query of [choice,"Should I move closer to my parents?","I need advice on whether to change jobs."]) {
      expect((await ask(90,query)).agent_context).toContain("aim first");
      expect((await ask(145,query)).companion?.reflection).toBeNull();
      const next=await ask(201,query);
      expect(next.agent_context).toContain("early in the reply");
      expect(next.companion?.reflection?.observations.map(o=>o.source.event_id)).toEqual(["c","d"]);
    }
    f.remove("d");
    expect((await ask(201)).companion?.reflection).toBeNull();
    f.remove("c");
    expect((await ask(201)).agent_context).toBe(paced.agent_context);
    f.event("b","I went swimming yesterday.",at(51),{revision:2});
    expect((await ask(201)).companion?.reflection).toBeNull();
  } finally {f.store.close();}
});

test("a personal decision needs independent owner reactions to timing itself",async()=>{
  const f=companionFixture();
  try {
    const ask=(query=choice,opts={})=>f.recall(query,at(180),{...owner,...opts});
    say(f,"scoped",2,"I was relieved when you listened to me before offering advice about my song.");
    say(f,"a",30,earlier[0]);
    say(f,"assistant",54,earlier[1],assistant);
    say(f,"repeat",80,earlier[0]);
    expect((await ask()).companion?.reflection).toBeNull();
    say(f,"b",90,earlier[1]);
    expect((await ask()).agent_context).toContain("aim first");
    for (const opts of [{unverified_speaker:true,conversation_scope:"thread"}, {conversation_scope:"thread"},
        {session_start:true},{withhold_history:true},{companion_details:false},{token_budget:0},
        {reply_style:"listen"},{reply_style:"advise"},{recent_context:[{role:"user",content:"Read the next line aloud."}]}])
      expect((await ask(choice,opts)).companion?.reflection?.observations??[]).toEqual([]);
    for (const query of ["Should I leave my job running overnight?","Should I take the job? No advice.",
        "Should she leave her job?","He asked, “Should I accept the job?”","Should I tell my friend my password?",
        "I’m scared. Should I quit my job?","Please give me three options. "+choice])
      expect((await ask(query)).agent_context,query).not.toContain("aim first");
    say(f,"hurt",140,"You broke my trust.");
    expect((await ask()).companion?.reflection).toBeNull();
  } finally {f.store.close();}
});

test("unresolved or withdrawn standing requests cannot be settled by an inferred habit",async()=>{
  const f=companionFixture();
  try {
    const ask=()=>f.state(choice,at(100),owner);
    say(f,"a",2,earlier[0]);
    say(f,"b",13,earlier[1]);
    say(f,"direct",18,"When I ask for advice, please be direct.",{},"support_preference");
    expect((await ask()).response.preference?.style).toBe("candid");
    for (let n=0;n<24;n++)
      say(f,"other"+n,36+n,"When I'm nervous, please listen.",{},"support_preference");
    expect((await ask()).reflection).toBeNull();
    for (let n=0;n<24;n++) f.remove("other"+n);
    say(f,"conflict",22,"When I ask for advice, please be gentle.",{},"support_preference");
    expect((await ask()).response.preference).toBeUndefined();
    expect((await ask()).reflection).toBeNull();
    say(f,"new",39,"When I ask for advice, please be gentle instead.",{},"support_preference");
    expect((await ask()).response.preference?.style).toBe("gentle");
    say(f,"withdraw",52,"I withdraw my request about when I ask for advice.",{},"support_preference");
    expect((await ask()).response.preference).toBeUndefined();
    expect((await ask()).reflection).toBeNull();
  } finally {f.store.close();}
});
