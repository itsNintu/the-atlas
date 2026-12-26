import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {atlasTurnInstructions,pairedHistoryGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";

const subject="offering free repairs at the station";
const reason="a workshop can help stranded passengers";
const opinion="What was your earlier stance on "+subject+"?";
const event="I carried the red suitcase to the pier";
const question="When "+event+", what broke?";
const report=event+" and snapped the handle.";

function visit() {
  const f=companionFixture();
  const tell=(id:string,text:string,object=text)=>{
    const {decision,e}=f.seed(id,at(2),text,{predicate:"personal_moment",object});
    expect(companionEpisodeAllowed(decision,e),text).toBe(true);
  };
  function view(id:string,topic:string,object:string) {
    const {decision,e}=f.seed(id,at(3),"I favor "+topic+" because "+object+".",
      {predicate:"agent_favors",subject:topic,object},assistant);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
  }
  view("view",subject,reason);
  view("other-view","offering free repairs at the market","volunteers work nearby");
  tell("elsewhere","I carried the red suitcase to the depot and broke the lock.");
  tell("other","I carried the blue suitcase to the pier and snapped the strap.");
  tell("rival","We carried the red suitcase to the pier and cracked the lid.");
  const read=async(q=question+" "+opinion,extra={})=>await f.recall(q,at(6),{
    unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220,...extra,
  }) as AtlasPacket;
  return {...f,read,tell};
}

test("the requested outcome and an earlier opinion stand independently in either order",async()=>{
  for (const order of [["user","view"],["view","user"]]) {
    const f=visit();
    try {
      f.tell("user",report);
      const live=new Set(order);
      for (const removed of [undefined,...order]) {
        if (removed) {f.remove(removed);live.delete(removed);}
        const key=live.has("view") ? live.has("user")?"both":"opinion" : live.has("user")?"account":"neither";
        for (const ask of [question,"What broke when "+event+"?","What did I break when "+event+"?"]) {
          for (const q of [ask+" "+opinion,opinion+" "+ask]) {
            const p=await f.read(q);
            expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],q).toEqual(live.has("user")?["user"]:[]);
            expect(p.companion?.opinions.flatMap(o=>o.basis.map(b=>b.source.event_id)),q).toEqual(live.has("view")?["view"]:[]);
            expect(p.agent_context.includes(report),q).toBe(live.has("user"));
            expect(p.agent_context.includes(reason),q).toBe(live.has("view"));
            expect(p.agent_context).not.toMatch(/lock|strap|lid|volunteers/);
            expect(atlasTurnInstructions(p),q).toBe(pairedHistoryGuidance[key]);
          }
        }
      }
    } finally {f.store.close();}
  }
});

test("neither a matching outing nor a break in another incident supplies the requested outcome",async()=>{
  const f=visit();
  try {
    for (const [i,ending] of [
      ".", " and fixed the handle.", " and found a broken handle.", " and almost snapped the handle.",
      " and snapped a photo.", " and broke a record.", " and I broke my promise.", " and cracked a joke.",
      " and snapped it.", " and a friend broke the lock.", " and broke the rules at the station.",
      " office and snapped the handle.", " and lost the key. I broke my bag at home.",
      ". I snapped a handle on a different trip.", " and broke the handle in the play.",
      " and snapped the handle. I was guessing.", " and snapped the handle. My mother was fired.",
    ].entries()) f.tell("other-"+i,event+ending);
    f.tell("truncated",report+" I saw a gull.",report);
    for(const q of [question+" "+opinion,opinion+" "+question]) {
      const p=await f.read(q);
      expect(p.companion?.recollections).toBeUndefined();
      expect(atlasTurnInstructions(p)).toBe(pairedHistoryGuidance.opinion);
    }
    const target=event+" and the wheel broke.";
    f.tell("wheel",target);
    expect((await f.read()).agent_context).toContain(target);
    // An object broke. There is no report of the person breaking it.
    expect((await f.read("What did I break when "+event+"? "+opinion)).companion?.recollections).toBeUndefined();
    f.tell("handle",report);
    expect((await f.read()).companion?.recollections).toBeUndefined();
    f.remove("wheel");
    expect((await f.read()).agent_context).toContain(report);
  } finally {f.store.close();}
});

test("a request for a finding binds the action to that outing and that speaker",async()=>{
  const f=visit();
  try {
    const outing="I cleaned out the storage room";
    const ask=opinion+" What did I find when "+outing+"?";
    for (const [i,ending] of [
      " and bought a wooden bowl.", " and my sister found a picture.",
      ". I found a fountain pen at the park.", " and found something.",
      " and found the key was missing.", " and found it.", " and found the box empty.",
      " and found the lock broken.", " and found the puzzle difficult.",
    ].entries()) f.tell("non-answer-"+i,outing+ending);
    expect((await f.read(ask)).companion?.recollections).toBeUndefined();
    const target=outing+" and found a wooden mallet.";
    f.tell("target",target);
    expect((await f.read(ask)).agent_context).toContain(target);
    expect((await f.read(ask.replace("did I find","did I lose"))).companion?.recollections).toBeUndefined();
    f.remove("target");
    expect((await f.read(ask)).companion?.recollections).toBeUndefined();
  } finally {f.store.close();}
});

test("asking about a particular outcome cannot override a different addressee or a history restriction",async()=>{
  const f=visit();
  try {
    f.tell("user",report);
    const direct=question+" "+opinion;
    for (const q of ["Mira, "+direct,"Please proofread this. "+direct,"He asked, “"+direct+"”",
      direct+" Don't check my history.", "We're sharing my screen. "+direct]) {
      const p=await f.read(q);
      expect(p.companion?.response.paired_history,q).toBeUndefined();
      expect(p.agent_context,q).not.toMatch(/handle|strap|stranded/);
    }
    for (const extra of [{withhold_history:true},{token_budget:8},{companion_details:false},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"new"},
      {recent_context:[{role:"user",content:"Let's act out the next scene."}]}]) {
      const p=await f.read(direct,extra);
      expect(p.companion?.response.paired_history).toBeUndefined();
      expect(p.agent_context).not.toMatch(/handle|strap|stranded/);
    }
  } finally {f.store.close();}
});

test("an explicit speaker can report an outcome during a shared activity in either order",async()=>{
  const f=visit();
  try {
    const outing="we loaded the green van";
    const ask="When "+outing+", what did I drop? "+opinion;
    f.tell("joint","We loaded the green van and dropped a canvas bag.");
    f.tell("swapped","I loaded the green van and dropped a red box.");
    f.tell("someone","When we loaded the green van, a friend dropped a lantern.");
    expect((await f.read(ask)).companion?.recollections).toBeUndefined();
    for (const [i,report] of [
      "When we loaded the green van, I dropped a porcelain vase.",
      "I dropped a porcelain vase when we loaded the green van.",
      "We loaded the green van and I dropped a porcelain vase.",
    ].entries()) {
      f.tell("report-"+i,report);
      const p=await f.read(ask);
      expect(p.agent_context,report).toContain(report);
      expect(p.agent_context).not.toMatch(/canvas bag|red box|lantern/);
      expect(atlasTurnInstructions(p)).toBe(pairedHistoryGuidance.both);
      f.remove("report-"+i);
    }
    expect((await f.read(ask)).companion?.recollections).toBeUndefined();
  } finally {f.store.close();}
});

test("a short follow-up still requires the requested detail in the same report",async()=>{
  const f=visit();
  try {
    const recall="Remember when "+event+"? ";
    const view="What was your view on "+subject+"?";
    const positive=recall+"What broke? "+view;
    f.tell("target",report);
    expect((await f.read(positive)).agent_context).toContain(report);
    for(const q of [recall+"What did I drop? "+view,view+" "+recall+"What did I lose?",
      recall+"What did I find, and what did you think about "+subject+"?"]) {
      const p=await f.read(q);
      expect(p.companion?.recollections,q).toBeUndefined();
      expect(atlasTurnInstructions(p)).toBe(pairedHistoryGuidance.opinion);
    }
    // Leaving an unrecognized follow-up out of the search would
    // incorrectly turn the outing alone into an answer to that question.
    for (const question of ["What did I buy?", "What did we forget?", "What did I say?", "Why did I go?"]) {
      const p=await f.read(recall+question+" "+view);
      expect(p.companion?.recollections,question).toBeUndefined();
      expect(p.agent_context).not.toContain(report);
    }
    f.remove("target");
    f.tell("incomplete",event+" and bought the ticket.");
    expect((await f.read(positive)).companion?.recollections).toBeUndefined();
    expect((await f.read(recall+"What went wrong? "+view)).companion?.recollections).toBeUndefined();
    for(const detail of ["left scratches on the steps","left a stain on the carpet"]) {
      f.tell(detail,event+" and "+detail+".");
      expect((await f.read(recall+"What went wrong? "+view)).agent_context).toContain(detail);
      expect((await f.read(positive)).companion?.recollections).toBeUndefined();
      f.remove(detail);
    }
  } finally {f.store.close();}
});
