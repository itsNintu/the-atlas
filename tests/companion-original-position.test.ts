import { expect, test } from "bun:test";
import { atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { memoryTokens } from "../src/memory.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const proposal="lending the darkroom keys to teenagers";
const related="lending the studio keys to teenagers";
const object="the darkroom keys";
const original="What was your original view on "+proposal+"?";
const current="What do you think of "+proposal+"?";
const details={unverified_speaker:false,companion_details:true,token_budget:300};
const reasons=["the emergency shower needs repair","the shower works but nobody can supervise","a trained volunteer will attend"];
const prompts=[original,"What was your initial position on "+proposal+"?",
  "What did you first think about "+proposal+"?", "How has your view of "+proposal+" changed over time?",
  "What do you think of "+related+"? "+original,"I opposed "+proposal+". "+original,
  "You argued against "+proposal+". Remind me why.","You used to oppose "+proposal+". What changed your mind?",
  "Your argument against "+proposal+" was that "+reasons[2]+", right?"];

function history(){
  const f=companionFixture();
  const say=(event:string,day:number,subject:string,stance:"favor"|"oppose"|"undecided",object:string,target?:string)=>
    f.seed(event,at(day),"I "+(stance==="undecided"?"am undecided about":stance)+" "+subject+" because "+object+".",
      {subject,predicate:stance==="undecided"?"agent_undecided":"agent_"+stance+"s",object,
       ...(target?{change:{type:"state_change",target_ids:[target]}}:{})},{...assistant,thread_id:"visit-"+day}).id;
  say("keys",1,object,"oppose","the plastic handles crack in winter");
  say("studio",2,related,"favor","the painters need their own entrance");
  f.seed("user",at(3),"I oppose "+proposal+" because my son lost his key.",
    {kind:"assertion",subject:"Alex",predicate:"opposes",object:proposal});
  const first=say("first",4,proposal,"oppose",reasons[0]);
  say("prints",6,"selling the darkroom prints to tourists","oppose","portraits require permission for resale");
  const middle=say("middle",8,proposal,"undecided",reasons[1],first);
  say("last",13,proposal,"favor",reasons[2],middle);
  return f;
}

test("a question about the initial position follows the supported chain, including under a false premise",async()=>{
  const f=history();
  try {
    for (const q of prompts) for (const settings of [{},details]) {
      const p=await f.recall(q,at(17),settings);
      expect(p.companion?.opinions,q).toMatchObject([{topic:proposal,view:"favor",basis:[{source:{event_id:"last"}}]}]);
      expect(p.companion?.earlier_opinions?.map(v=>v.source.event_id),q).toEqual(["middle","first"]);
      expect(p.context).toBe("");
      for (const reason of reasons) expect(p.agent_context).toContain(reason);
      expect(atlasTurnInstructions(p as AtlasPacket)).toContain("partial history");
    }
    for (const token_budget of [1,32,64,90,110,140,300]) {
      const p=await f.recall(original,at(17),{...details,token_budget});
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
      expect(reasons.filter(x=>p.agent_context!.includes(x))).toHaveLength(p.companion?.response.opinions_included?3:0);
      if (!p.companion?.response.included) expect(atlasTurnInstructions(p as AtlasPacket)).toBe("");
    }
    for (const q of ["What was your previous view on "+proposal+"?","Have you changed your mind about "+proposal+"?"])
      expect((await f.state(q)).earlier_opinions?.map(v=>v.source.event_id)).toEqual(["middle"]);
    for (const q of ["Mara, "+original, "Mara. "+original, "My sister asked. "+original,
        "Edit this. "+original, "“"+original+"”","Please stop. "+original])
      expect((await f.state(q,at(17),details)).opinions,q).toEqual([]);
    for (const options of [{withhold_history:true},{conversation_scope:"thread",thread_id:"separate"},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},{recorded_at:"2020-01-01T00:00:00.000Z"}])
      expect((await f.state(original,at(17),{...details,...options})).opinions).toEqual([]);
  } finally {f.store.close();}
});

test("the earliest supported reason is bounded by both surviving replacements and the lookup time",async()=>{
  for(const removed of ["first","middle","last"]) {
    const f=history();
    try {
      expect((await f.state(original,at(7))).earlier_opinions).toBeUndefined();
      expect((await f.state(original,at(11))).opinions[0].view).toBe("unsettled");
      f.remove(removed);
      const names=["first","middle","last"];
      const survivors=names.filter(id=>id!==removed);
      const p=await f.recall(original,at(17),details);
      expect(p.companion?.earlier_opinions).toMatchObject([{source:{event_id:survivors[0]},replaced_by:{event_id:survivors[1]}}]);
      expect(JSON.stringify(p)).not.toContain(reasons[names.indexOf(removed)]);
      const now=await f.state(current);
      expect(now.earlier_opinions).toBeUndefined();
      expect(now.opinions.map(v=>v.basis[0].source.event_id)).toEqual([survivors[1]]);
    } finally {f.store.close();}
  }
});

test("the object alone never certifies a position on a proposal before it exists or after deletion",async()=>{
  const f=history();
  try {
    for (const day of [3,17]) {
      if (day===17) for (const id of ["last","middle","first"]) f.remove(id);
      for (const q of [...prompts,current]) {
        const p=await f.recall(q,at(day),details);
        expect(p.companion?.opinions,q).toEqual([]);
        expect(p.companion?.earlier_opinions).toBeUndefined();
        if (q!==current) expect(atlasTurnInstructions(p as AtlasPacket)).toContain("can’t verify");
      }
      expect((await f.state("What do you think of "+object+"?",at(day))).opinions[0].topic).toBe(object);
      expect((await f.state("What do you think of "+related+"?",at(day))).opinions[0].topic).toBe(related);
    }
  } finally {f.store.close();}
});

test("an unsupported or disputed predecessor cannot establish an original view",async()=>{
  for (const kind of ["unlinked","backdated","disputed"]) {
    const f=companionFixture();
    try {
      const first=f.seed("one",at(5),"I oppose "+proposal+" because "+reasons[0]+".",
        {predicate:"agent_opposes",subject:proposal,object:reasons[0]},assistant);
      const rivals=[first.id];
      if (kind==="disputed") rivals.push(f.seed("rival",at(6),"I am undecided about "+proposal+" because "+reasons[1]+".",
        {subject:proposal,predicate:"agent_undecided",object:reasons[1],change:{type:"conflict",target_ids:[first.id]}},assistant).id);
      f.seed("new",at(10),"I favor "+proposal+" because "+reasons[2]+".",
        {subject:proposal,predicate:"agent_favors",object:reasons[2],valid_from:kind==="backdated"?at(4):at(10),
         ...(kind!=="unlinked"?{change:{type:"state_change",target_ids:rivals}}:{})},assistant);
      const p=await f.recall(original,at(14),details);
      expect(p.companion?.earlier_opinions).toBeUndefined();
      expect(p.agent_context).toContain("Leave any earlier position unverified");
      expect(atlasTurnInstructions(p as AtlasPacket)).toContain("unverified");
    } finally {f.store.close();}
  }
});
