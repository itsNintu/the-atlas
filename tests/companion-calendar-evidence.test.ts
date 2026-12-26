import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {datedIncident,incidentTime} from "../src/companion-incident-time.ts";
import {memoryTokens} from "../src/memory.ts";
import {companionFixture} from "./companion-fixture.ts";
import type {ReadRequest} from "../src/companion-reader.ts";

const detailed={companion_details:true,unverified_speaker:false};
const baseline="2026-11-04T12:00:00.000Z";
const day=86_400_000;
const iso=(d:number,ref=baseline)=>new Date(Date.parse(ref)+d*day).toISOString();
const days=["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
const partner="Who did I play chess with last Saturday?";
function fixture(){
  const f=companionFixture();
  const tell=(id:string,message:string,when:string,flags={})=>{
    const {decision,e}=f.seed(id,when,message,{predicate:"personal_moment"},flags);
    expect(companionEpisodeAllowed(decision,e),message).toBe(true);
  };
  const read=async(query=partner,now=baseline,opts={})=>{
    const p=await f.recall(query,now,{...detailed,...opts});
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    return p.companion?.recollections?.map(r=>r.source.event_id)??[];
  };
  return {...f,tell,read};
}

test("last means strictly earlier, this week starts on Monday and weekends must have happened",()=>{
  const ask=(detail:string,ref:string)=>incidentTime("where did i leave my notebook "+detail,ref)!;
  const source="i left my notebook at the workshop today";
  for(const ref of ["2024-01-01T00:00:00.000Z","2024-02-26T23:59:59.999Z"]) {
    for(let weekday=0;weekday<7;weekday++){
      const date=iso(weekday,ref);
      for(let requested=0;requested<7;requested++){
        const label=days[(1+requested)%7];
        const previous=requested<weekday?requested:requested-7;
        const prior=ask("last "+label,date);
        const current=ask("this "+label,date);
        expect(prior([source],iso(previous,ref))).toBe(true);
        expect(prior([source],iso(previous-7,ref))).toBe(false);
        expect(current([source],iso(requested,ref))).toBe(requested<=weekday);
        expect(current([source],iso(requested-7,ref))).toBe(false);
      }
      const weekend=ask("last weekend",date);
      expect(weekend([source],iso(-1,ref))).toBe(true);
      expect(weekend([source],iso(-2,ref))).toBe(true);
      expect(weekend([source],iso(-3,ref))).toBe(false);
      expect(weekend([source],iso(5,ref))).toBe(false);
    }
  }
  for(const ask of ["what time is our meeting this friday","did i book an appointment next thursday",
    "where do we meet this tuesday","i have plans this sunday"])
    expect(datedIncident(ask,baseline)).toBeUndefined();
});

test("identical words on different days retain their own witnesses through expiry and deletion",async()=>{
  for(const [date,weekday,long] of [["2023-12-31","Sunday","December 31, 2023"],["2024-02-29","Thursday","29 February 2024"]]){
    const f=fixture();
    try{
      const time=(n:number)=>iso(n,date+"T00:00:00.000Z");
      const report="I left my amber notebook at the workshop yesterday.";
      f.tell("earlier",report,time(-6));
      f.tell("later",report,time(1));
      const query="Where did I leave my amber notebook ";
      for(const when of ["last "+weekday,"on "+date,"on "+long,"on "+weekday+", "+long])
        expect(await f.read(query+when+"?",time(2)),when).toEqual(["later"]);
      expect(await f.read(query+"on February 30, 2024?",time(2))).toEqual([]);
      expect(await f.read(query+"last "+weekday+"?",time(8))).toEqual([]);
      expect(await f.read(query+"on "+time(-7).slice(0,10)+"?",time(2))).toEqual(["earlier"]);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT COUNT(*) AS n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
      expect(await f.read(query+"last "+weekday+"?",time(2))).toEqual(["later"]);
      f.remove("later");
      expect(await f.read(query+"last "+weekday+"?",time(2))).toEqual([]);
    } finally {f.store.close()}
  }
});

test("a dated invitation needs a participant in the action, in one complete firsthand report",async()=>{
  const f=fixture();
  try{
    for(const [i,line] of [
      "I played chess with Ari every Saturday.",
      "I played chess with my sister's pieces last Saturday.",
      "I played chess with a computer last Saturday.",
      "I played chess with Roy before last Saturday.",
      "I played chess with Cam last Saturday. Actually, that was Sunday.",
      "I played chess with Pam on Sunday, October 31, 2026.",
      "I played chess with my teacher. I went dancing last Saturday.",
      "I watched my sister play chess with Pam last Saturday.",
      "I planned to play chess with Jia last Saturday.",
      "I played chess with Lin on Saturday.",
    ].entries()) f.tell("other-"+i,line,iso(-1));
    expect(await f.read()).toEqual([]);
    f.tell("right","I played chess with Jean yesterday.",iso(-3));
    expect(await f.read()).toEqual(["right"]);
    expect(await f.read("Who did I play chess with last weekend?")).toEqual(["right"]);
    expect(await f.read("Who did I play chess with on October 31, 2026?")).toEqual(["right"]);
    for(const options of [{withhold_history:true},{companion_details:false},{token_budget:0},
      {conversation_scope:"thread",thread_id:"elsewhere"},
      {conversation_scope:"thread",unverified_speaker:true,thread_id:"guest"}])
      expect(await f.read(partner,baseline,options)).toEqual([]);
    for(const question of ["My screen is shared. "+partner,"Translate this. "+partner,
      "No personal history. "+partner,"Who did I play chess with last Sunday?",
      "Who did I play cards with last Saturday?"]) expect(await f.read(question),question).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND scope='agent:wren' AND principal_id=?",f.actor.id);
    await expect(f.read()).rejects.toMatchObject({code:"memory_grant_required"});
  }finally{f.store.close()}
});

test("repeated, conflicting, denied and withdrawn reports of a participant stay distinct",async()=>{
  for(const [later,ok] of [
    ["I didn't play chess with Jo last Saturday.",true],
    ["I didn't play chess with Ari last Sunday.",true],
    ["I played chess with Jo last Saturday.",false],
    ["I didn't play chess with Ari last Saturday.",false],
    ["I did not play chess on October 31, 2026.",false],
    ["I played chess alone last Saturday.",false],
  ] as const) {
    const f=fixture();
    try{
      const story="Ari and I played chess last Saturday.";
      f.tell("past",story,iso(-3));
      f.tell("repeat",story,iso(-2));
      expect(await f.read()).toEqual(["repeat"]);
      f.tell("later",later,iso(-1));
      expect(await f.read(),later).toEqual(ok?["repeat"]:[]);
      f.remove("later");
      expect(await f.read()).toEqual(["repeat"]);
      f.remove("repeat");
      expect(await f.read()).toEqual(["past"]);
    }finally{f.store.close()}
  }
});

test("a conflicting full calendar date cannot reach the local reader, even after removal",async()=>{
  const f=fixture(),calls:ReadRequest[]=[];
  try{
    const other="I bought a green lamp at the auction on January 19, 2024.";
    const question="What did I buy at the auction on 2024-01-20?";
    f.tell("false",other,"2024-01-21T17:11:00.000Z");
    f.tell("true","I bought a red lamp at the auction yesterday.","2024-01-21T17:12:00.000Z");
    f.memory.reader={enabled:()=>true,async score(request){
      calls.push(request);
      return request.texts.map(()=>20);
    }};
    expect(await f.read(question,baseline,{valid_at:undefined})).toEqual(["true"]);
    expect(calls.flatMap(r=>r.texts)).not.toContain(other);
    calls.length=0;
    f.remove("true");
    expect(await f.read(question,baseline,{valid_at:undefined})).toEqual([]);
    expect(calls).toEqual([]);
  } finally {f.store.close()}
});

for (const [action,past] of [["go hiking","went hiking"],["ride home","rode home"],["walk home","walked home"]]) {
  test("a dated companion for "+action+" respects the report's own calendar and denials",async()=>{
    const f=fixture();
    try {
      const question="Who did I "+action+" with last Saturday?";
      const report="I "+past+" with Gene yesterday.";
      f.tell("right",report,iso(-3));
      expect(await f.read(question)).toEqual(["right"]);
      f.tell("other","I "+past+" with Caro yesterday.",iso(-2));
      expect(await f.read(question)).toEqual(["right"]);
      expect(await f.read("Who did I "+action+" with last Sunday?")).toEqual(["other"]);
      expect(await f.read(question,iso(7))).toEqual([]);
      f.tell("denial","I didn't "+action+" with Gene last Saturday.",iso(-1));
      expect(await f.read(question)).toEqual([]);
      f.remove("denial");
      expect(await f.read(question)).toEqual(["right"]);
      f.remove("right");
      expect(await f.read(question)).toEqual([]);
    } finally {f.store.close();}
  });
}
