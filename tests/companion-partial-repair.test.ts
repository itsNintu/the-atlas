import { expect, test } from "bun:test";
import { memoryTokens } from "../src/memory.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const ask="What have we been through together?";
const a="You hurt me over the wedding toast.";
const b="You let me down over the train tickets.";
const x="I forgive you for the wedding toast.";
const y="I accept your apology for the train tickets.";
const privateRead={unverified_speaker:false,companion_details:true};
type Story=ReturnType<typeof companionFixture>;
const ids=(s:Awaited<ReturnType<Story["state"]>>)=>s.reflection?.observations.map(o=>o.source.event_id);

test("a specific step is worth remembering even while another concern remains open",async()=>{
  for (const [first,last] of [[x,y],[y,x],["I trust you with the train tickets.",x]]) {
    const f=companionFixture();
    try {
      for (let i=0;i<10;i++) f.seed("v"+i,at(1+7*i),"I trust you. I care about you.");
      f.seed("a",at(80),a);
      f.seed("b",at(88),b);
      const read=(d=100)=>f.state(ask,at(d),privateRead);
      const before=await read();
      f.seed("step",at(96),first);
      const partial=await read();
      expect(partial.relationship).toMatchObject({repair:"unresolved",trust:before.relationship.trust,
        tension:before.relationship.tension});
      const cue=first.startsWith("I trust")?"trust":"repair";
      expect(ids(partial)).toEqual(expect.arrayContaining(["a","b","step"]));
      expect(partial.reflection?.observations.at(-1)?.signals).toEqual([cue+" on one issue"]);
      expect(partial.reflection?.description).toContain("other concerns");
      const quiet=await read(222);
      expect(quiet.relationship.repair).toBe("settled");
      expect(quiet.reflection).toEqual(partial.reflection);
      expect((await f.state("Hello",at(222))).response.tone).not.toMatch(/affectionate|playful|on one issue/);
      f.seed("reply",at(103),last);
      const healing=await read(104);
      expect(healing.relationship.repair).toBe("healing");
      expect(ids(healing)?.slice(-4)).toEqual(["a","b","step","reply"]);
      expect(healing.reflection?.description).not.toContain("other concerns");
      expect(await read()).toEqual(partial);
      f.remove("reply");
      expect((await read(104)).reflection).toEqual(partial.reflection);
      f.remove("step");
      expect(await read()).toEqual(before);
    } finally {f.store.close()}
  }
});

test("the dated example needs both concerns, with the exact passage for each gesture",async()=>{
  for (const removed of ["a","b","step"]) {
    const f=companionFixture();
    try {
      f.seed("a",at(1),a);
      f.seed("b",at(2),b);
      const extra="I forgive you for the flowers.";
      const {e,decision}=f.seed("step",at(3),extra+" "+x,{object:extra});
      const id=f.worker.apply(e,{...decision,object:x},undefined,"disabled",f.memory.authorize(f.actor,"wren"));
      const read=()=>f.state("How close are we?",at(5));
      expect((await read()).reflection?.observations.at(-1)?.source.memory_id).toBe(id);
      if (removed==="step") f.event(removed,extra,at(3),{revision:2});
      else f.remove(removed);
      const after=await read();
      expect(ids(after)).not.toContain(removed);
      expect(after.relationship.repair).toBe(removed==="b"?"healing":"unresolved");
      expect(JSON.stringify(after)).not.toContain("on one issue");
    } finally {f.store.close()}
  }
});

test("simultaneous gestures preserve both witnesses without implying a sequence",async()=>{
  const baseline=new Map<string,string>();
  for (const second of [y,"I trust you with the train tickets."]) for (const reverse of [true,false]) {
    const f=companionFixture();
    try {
      for (const [i,text] of [a,b,"You lied to me about my suitcase."].entries())
        f.seed("hurt"+(reverse?2-i:i),at(1),text);
      for (const [i,text] of [x,second].entries())
        f.seed("step"+(reverse?1-i:i),at(2),text);
      const reply=await f.recall(ask,at(3));
      expect(ids(reply.companion!)).toHaveLength(5);
      expect(reply.agent_context).toContain(second===y?"repair on one issue":"repair on one issue, trust on one issue");
      expect(reply.agent_context?.match(/2026-01-02/g)).toHaveLength(1);
      if (baseline.has(second)) expect(reply.agent_context).toBe(baseline.get(second)!);
      baseline.set(second,reply.agent_context!);
      f.seed("again",at(2),"You hurt me again.");
      expect((await f.recall(ask,at(3))).agent_context).not.toContain("on one issue");
    } finally {f.store.close()}
  }
});

test("a different description of one disclosure, a reservation or a different speaker cannot establish progress",async()=>{
  for (const [one,two,gesture,options] of [
    ["You broke my trust by sharing my address.","You hurt me over my address.","I forgive you for revealing my address.",{}],
    [a,b,"I forgive you for that.",{}],
    [a,b,"I forgive you for the rehearsal toast.",{}],
    [a,b,x+" The issue remains open.",{}], [a,b,x,assistant],
    [a,b,x,{author_id:"guest",thread_id:"guest"}], [a,b,x,{companion_curation:false}],
  ] as const) {
    const f=companionFixture();
    try {
      f.seed("a",at(2),one);
      f.seed("b",at(3),two);
      f.seed("step",at(4),gesture,{},options);
      const reply=await f.recall(ask,at(5),privateRead);
      expect(reply.companion?.relationship.repair,gesture).toBe("unresolved");
      expect(ids(reply.companion!)).not.toContain("step");
      expect(reply.agent_context).not.toContain("on one issue");
    } finally {f.store.close()}
  }
});

test("the history stays private and the sequence of dates travels together under a token limit",async()=>{
  const f=companionFixture();
  try {
    f.seed("a",at(4),a); f.seed("b",at(9),b); f.seed("step",at(15),x);
    const read=(token_budget:number)=>f.recall(ask,at(17),{...privateRead,token_budget});
    const full=await read(200);
    expect(full.companion?.response.milestones_included).toBe(true);
    expect(JSON.stringify(full)).not.toMatch(/wedding|toast|train tickets/);
    for (const budget of [0,1,32,64,full.tokens_used-1,full.tokens_used]) {
      const r=await read(budget);
      expect(r.tokens_used).toBe(memoryTokens(r.agent_context!));
      expect(r.tokens_used).toBeLessThanOrEqual(budget);
      for (const d of [4,9,15])
        expect(r.agent_context!.includes(at(d).slice(0,10))).toBe(!!r.companion?.response.milestones_included);
    }
    for (const options of [{withhold_history:true},{unverified_speaker:true,thread_id:"other",conversation_scope:"thread"}]) {
      const hidden=await f.recall(ask,at(17),options);
      expect(hidden.companion?.grounding.sources).toEqual([]);
      expect(hidden.agent_context).not.toMatch(/2026|repair|concern|one issue/);
    }
    for (const question of ["Do you care about me?","How are you?","I need to vent.","Goodbye.","Don't record this."]) {
      const reply=await f.recall(question,at(17),privateRead);
      expect(reply.agent_context).not.toMatch(/2026|on one issue|wedding|toast|train tickets/);
    }
  } finally {f.store.close()}
});
