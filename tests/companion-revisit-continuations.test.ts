import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {revisit} from "../src/companion-revisit.ts";
import {atlasTurnInstructions,pairedHistoryGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";

const subject="offering a pottery workshop";
const reason="visitors can try using a wheel";
const report="I broke a copper buckle and borrowed a clasp from the cobbler.";
const question="What happened when I broke a copper buckle and what was your view on "+subject+"?";
const preface="I remember the fair, but the details are hazy. ";
const reversed="What was your view on "+subject+"? I also want to remember the time I broke a copper buckle.";

function visit() {
  const f=companionFixture();
  const put=(id:string,text:string,object=text)=>{
    const {e,decision}=f.seed(id,at(2),text,{predicate:"personal_moment",object});
    expect(companionEpisodeAllowed(decision,e),text).toBe(true);
  };
  const view=(id:string,topic:string,object:string)=>{
    const {e,decision}=f.seed(id,at(3),"I favor "+topic+" because "+object+".",
      {predicate:"agent_favors",object,subject:topic},assistant);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
  };
  view("opinion",subject,reason);
  view("nearby","offering a drawing workshop","visitors can learn perspective");
  put("similar","I broke a silver buckle and fixed it with wire.");
  put("other","A friend broke a copper buckle and I paid the bill.");
  const read=async(query=question,options={})=>
    await f.recall(query,at(9),{unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220,...options}) as AtlasPacket;
  return {...f,put,read};
}

test("a memory preface or a continued account cannot replace a deleted incident with one about a similar object",async()=>{
  for(const order of [["user","opinion"],["opinion","user"]]) {
    const f=visit();
    try {
      f.put("user",report);
      const live=new Set(order);
      for (const id of [undefined,...order]) {
        if(id) {f.remove(id);live.delete(id);}
        for(const q of [question,preface+question,reversed]) {
          const p=await f.read(q);
          expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],q).toEqual(live.has("user")?["user"]:[]);
          expect(p.companion?.opinions.flatMap(v=>v.basis.map(b=>b.source.event_id)),q).toEqual(live.has("opinion")?["opinion"]:[]);
          expect(p.agent_context.includes(report)).toBe(live.has("user"));
          expect(p.agent_context.includes(reason)).toBe(live.has("opinion"));
          expect(p.agent_context).not.toMatch(/silver|wire|bill|perspective/);
          const which=live.has("opinion") ? live.has("user")?"both":"opinion" : live.has("user")?"account":"neither";
          expect(atlasTurnInstructions(p),q).toBe(pairedHistoryGuidance[which]);
        }
      }
    } finally {f.store.close()}
  }
});

test("an extra clause still needs the complete original account and an unambiguous incident",async()=>{
  const f=visit();
  const direct="What happened when I broke a copper buckle? What was your opinion on "+subject+"?";
  try {
    f.put("partial",report+" I baked the bread.",report);
    const invalid=[
      "and I made it up.", "and admitted it was a lie.",
      "and borrowed a clasp in the play.", "and learned my father passed away.",
      "cover and replaced it.", "holder and repaired it.", "and I was wrong about that.",
      "and fixed it. I was guessing.", "and fixed it. My friend did it.",
      "and fixed it. I had made the whole thing up.", "and fixed it. I only wished it happened.",
      "and fixed it. It was a different object.",
    ];
    for(const [i,ending] of invalid.entries()) {
      f.put("bad-"+i,"I broke a copper buckle "+ending);
      for(const q of [question,direct]) {
        const p=await f.read(q);
        expect(p.companion?.recollections,ending).toBeUndefined();
        expect(p.agent_context).toContain(reason);
      }
      f.remove("bad-"+i);
    }
    f.put("buckle",report);
    for(const q of [question,direct]) expect((await f.read(q)).agent_context,q).toContain(report);
    f.put("rival","I broke a copper buckle and the strap fell apart.");
    for(const q of [question,direct]) expect((await f.read(q)).companion?.recollections,q).toBeUndefined();
  } finally {f.store.close()}
});

test("a preface cannot authorize another speaker, a staged question, an ambiguous proposal or withheld history",async()=>{
  const f=visit();
  try {
    f.put("user",report);
    for(const q of ["Jo, "+preface+question,preface+"Please translate "+question,
      preface+"My brother asked, “"+question+"”",preface+"What did you say about "+subject+"? "+question,
      preface+question+" Never mind.",preface+question+" What about your view on another workshop?",
      preface+question.replace(subject,subject+" or a drawing workshop")])
      expect(revisit(q,"wren"),q).toBeUndefined();
    for(const options of [{companion_details:false},{withhold_history:true},{token_budget:8},
      {conversation_scope:"thread",unverified_speaker:true,thread_id:"away"},
      {recent_context:[{role:"user",content:"Let's act out the next scene."}]}]) {
      const p=await f.read(preface+question,options);
      expect(p.agent_context).not.toMatch(/clasp|wire|bill/);
      expect(p.companion?.response.paired_history).toBeUndefined();
    }
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read'",f.actor.id);
    await expect(f.read(preface+question)).rejects.toMatchObject({status:403});
  } finally {f.store.close()}
});

test("an intervening description leaves the named object and setting intact",async()=>{
  const f=visit();
  const q="Remind me of the time I bought a satchel at the market and your opinion on "+subject+".";
  try {
    for(const [i,text] of [
      "I bought a satchel with a bronze clasp at the station.",
      "I bought a purse with a bronze clasp at the market.",
      "I bought a satchel strap with a bronze clasp at the market.",
      "I bought a satchel with a friend who worked at the market.",
      "My neighbor bought a satchel with a bronze clasp at the market. I paid the fare.",
      "I bought a satchel with a bronze clasp. I was at the market.",
    ].entries()) f.put("other-"+i,text);
    const target="I bought a satchel with a bronze clasp at the market.";
    f.put("target",target);
    expect((await f.read(q)).agent_context).toContain(target);
    expect((await f.read(q.replace("satchel","satchel with a silver clasp"))).companion?.recollections).toBeUndefined();
    f.remove("target");
    const remaining=await f.read(q);
    expect(remaining.companion?.recollections).toBeUndefined();
    expect(remaining.agent_context).toContain(reason);
  } finally {f.store.close()}
});

test("a requested result needs the same participant, activity and setting together",async()=>{
  const f=visit();
  const q="What was your take on "+subject+"? Also, remind me how my match at the club ended.";
  try {
    for(const [i,text] of [
      "I entered my tennis match at the club on Sunday.",
      "My son won his tennis match at the club. I helped with the equipment.",
      "I won my tennis match at the park with a lucky shot.",
      "We won our tennis match at the club before sunset.",
      "I lost my race at the club after a slow start.",
    ].entries()) f.put("other-"+i,text);
    const target="I won my tennis match at the club after a close final set.";
    f.put("target",target);
    expect((await f.read(q)).agent_context).toContain(target);
    expect((await f.read(q.replace("my match","my badminton match"))).companion?.recollections).toBeUndefined();
    f.put("rival","I lost my table-tennis match at the club after an hour.");
    expect((await f.read(q)).companion?.recollections).toBeUndefined();
    f.remove("rival");
    f.remove("target");
    const remaining=await f.read(q);
    expect(remaining.companion?.recollections).toBeUndefined();
    expect(remaining.agent_context).toContain(reason);
  } finally {f.store.close()}
});

test("a question about how an action happened needs a completed act and an explanation in one account",async()=>{
  const f=visit();
  const q="How did I tear my new jacket, and what was your earlier opinion on "+subject+"?";
  try {
    for(const [i,text] of [
      "I tore my new jacket on a trip.",
      "I tore my new jacket on a Thursday.",
      "I tore my old jacket on a bent hook.",
      "I fixed my new jacket with a needle.",
      "We tore my new jacket on a rusty fence.",
      "I tore my new jacket. I left my keys on a bent hook.",
    ].entries()) f.put("other-"+i,text);
    const target="I tore my new jacket on a bent hook.";
    f.put("target",target);
    expect((await f.read(q)).agent_context).toContain(target);
    f.remove("target");
    const remaining=await f.read(q);
    expect(remaining.companion?.recollections).toBeUndefined();
    expect(remaining.agent_context).toContain(reason);
    const repair="I repaired my blue jacket with a patch.";
    f.put("repair",repair);
    expect((await f.read(q.replace("tear my new","repair my blue"))).agent_context).toContain(repair);
  } finally {f.store.close()}
});

test("a crowded incident search cannot turn an unchecked account into a unique result",async()=>{
  const f=visit();
  try {
    f.put("target",report);
    for(let i=0;i<24;i++) f.put("crowd-"+i,"I examined a copper buckle at booth number "+i+".");
    for(const q of [question,"What happened when I broke a copper buckle? What was your opinion on "+subject+"?"]) {
      const p=await f.read(q);
      expect(p.companion?.recollections,q).toBeUndefined();
      expect(p.agent_context).toContain(reason);
    }
  } finally {f.store.close()}
});
