import {expect,test} from "bun:test";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

const question="How has our relationship changed?";
const concern="You broke my trust by revealing my address.";
const reconcile="I forgive you for sharing my address.";

test("specific forgiveness never erases a different concern, even after the tension fades",async()=>{
  for (const statement of [
    "I forgive you for the typo.",
    "I forgive you for the typo. My sister will forgive you for my address.",
    "I forgive you for the typo. I did not forgive you for my address.",
    "I accept your apology for being late.",
    "I forgive you for sharing my work address.",
    "I forgive you for the typo. The harm you caused by revealing my address is still unresolved.",
    "I trust you with the recipes.",
    "I trust you, but only with recipes.",
    "I can trust you again in the kitchen.",
    "I feel safe with you when we talk about cooking.",
    "I forgive you. I'm not ready to trust you again.",
    "I forgive you. The privacy issue remains open.",
  ]) {
    const f=companionFixture();
    try {
      for(let d=1;d<=19;d++) f.seed("visit-"+d,at(d),"I trust you. I love you. I appreciate your help.");
      f.seed("breach",at(21),concern);
      f.seed("later",at(22),statement);
      const reply=await f.recall(question,at(23));
      expect(reply.companion?.relationship.repair,statement).toBe("unresolved");
      expect(reply.companion?.reflection?.observations.map(o=>o.source.event_id),statement).not.toContain("later");
      expect(JSON.stringify(reply),statement).not.toMatch(/address|typo|kitchen|privacy issue/);
      expect((await f.state(question,at(112))).reflection?.description,statement).toContain("without a later sign of repair");
      expect((await f.state("Hello",at(112))).response.tone,statement).not.toMatch(/affectionate|playful/);
      f.seed("matched",at(113),reconcile);
      expect((await f.state(question,at(114))).reflection?.description,statement).not.toContain("without a later sign of repair");
      f.remove("matched");
      expect((await f.state(question,at(114))).reflection?.description,statement).toContain("without a later sign of repair");
    } finally {f.store.close()}
  }
});

test("a clipped expression cannot override an explicit reservation in the same source",async()=>{
  const f=companionFixture();
  try {
    f.seed("a",at(1),concern);
    const fragment="I forgive you.";
    f.seed("b",at(2),fragment+" The privacy breach is still unresolved.",{object:fragment});
    expect((await f.state(question,at(3))).relationship.repair).toBe("unresolved");
    f.seed("c",at(4),fragment);
    const confirmed=await f.state(question,at(5));
    expect(confirmed.relationship.repair).toBe("healing");
    expect(confirmed.reflection?.observations.map(o=>o.source.event_id)).toEqual(["a","c"]);
  } finally {f.store.close()}
});

test("independent concerns can be addressed in either order, including simultaneously",async()=>{
  for(const reverse of [false,true]) for(const simultaneous of [false,true]){
    const f=companionFixture();
    try {
      f.seed("a",at(1),"You hurt me over the first invoice.");
      f.seed("b",at(2),"You hurt me over the second invoice.");
      const messages=["I forgive you for the second invoice.","I forgive you for the first invoice."];
      if(reverse) messages.reverse();
      f.seed("first",at(3),messages[0]);
      expect((await f.state(question,at(4))).relationship.repair).toBe("unresolved");
      f.seed("last",at(simultaneous ? 3 : 4),messages[1]);
      const seen=await f.state(question,at(5));
      expect(seen.relationship.repair).toBe("healing");
      f.remove("first");
      expect((await f.state(question,at(5))).relationship.repair).toBe("unresolved");
      f.seed("broad",at(6),"I forgive you.");
      expect((await f.state(question,at(7))).relationship.repair).toBe("healing");
    }finally{f.store.close()}
  }
});

test("a simultaneous statement, echo or assistant's own forgiveness cannot resolve the user's concern",async()=>{
  const f=companionFixture();
  try {
    f.seed("a",at(1),concern);
    f.seed("same",at(1),reconcile);
    f.seed("speaker",at(2),reconcile,{},assistant);
    f.seed("echo",at(3),reconcile,{},{evidence_root_ids:["same"]});
    expect((await f.state(question,at(4))).relationship.repair).toBe("unresolved");
    f.seed("later",at(5),reconcile);
    expect((await f.state(question,at(6))).relationship.repair).toBe("healing");
    f.remove("later");
    expect((await f.state(question,at(6))).relationship.repair).toBe("unresolved");
  }finally{f.store.close()}
});

test("old concerns eventually lose influence even on new trust scoped to something else", async()=>{
  const f=companionFixture();
  try{
    f.seed("a",at(1),concern);
    f.seed("b",at(2500),"I trust you with the recipes.");
    const state=await f.state(question,at(2501));
    expect(state.relationship.trust).toBeGreaterThan(.55);
    expect(state.reflection?.observations.at(-1)?.source.event_id).toBe("b");
  }finally{f.store.close()}
});

test("an early qualified repair can survive many later apologies for different issues",async()=>{
  const f=companionFixture();
  try {
    f.store.transaction(()=>{
      f.seed("a",at(1),concern);
      f.seed("b",at(3),reconcile);
      for(let k=0;k<15;k++) f.seed("unrelated-"+k,at(5+k),"I forgive you for misplacing item "+k+".");
      for(let j=0;j<260;j++) f.seed("busy-"+j,at(20+Math.floor(j/18),j%18),"I am proud of cataloguing fossil "+j+".");
    });
    const state=await f.state(question,at(35));
    expect(state.grounding.window_full).toBe(true);
    expect(state.grounding.independent_experiences).toBeLessThanOrEqual(64);
    expect(state.relationship.repair).toBe("healing");
    expect(state.reflection?.observations.map(o=>o.source.event_id)).toEqual(["a","b"]);
    f.remove("b");
    expect((await f.state(question,at(35))).relationship.repair).toBe("unresolved");
  }finally{f.store.close()}
});

const account="You broke my trust when you put my old nickname in the concert program after I asked you to leave it out.";
const specific="I forgive you for putting my old nickname in the concert program.";
const renewal=" I trust you again.";

test("a named action can be acknowledged without exposing either the item or the destination",async()=>{
  for (const statement of [specific,specific.replace("forgive you","accept your apology"),
      specific.replace("old nickname","nickname")+renewal,
      specific.replace("concert program","program")+renewal]) {
    const f=companionFixture();
    try {
      f.seed("hurt",at(3),account);
      const read=()=>f.recall(question,at(8),{unverified_speaker:false,companion_details:true});
      const without=await read();
      f.seed("step",at(6),statement);
      const packet=await read();
      expect(packet.companion?.relationship.repair,statement).toBe("healing");
      expect(packet.companion?.reflection?.observations.map(o=>o.source.event_id)).toEqual(["hurt","step"]);
      expect(JSON.stringify(packet)).not.toMatch(/nickname|concert program|\|put\|/i);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT COUNT(*) AS n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
      expect((await read()).agent_context).toBe(packet.agent_context);
      f.event("step","I feel better today.",at(6),{revision:2});
      expect((await read()).companion?.reflection).toEqual(without.companion?.reflection);
    } finally {f.store.close();}
  }
});

test("an omitted qualifier needs explicit renewed trust and a single compatible action",async()=>{
  for (const [before,after] of [
    [account,specific.replace("old nickname","nickname")],
    [account,specific.replace("old nickname","new nickname")+renewal],
    [account,specific.replace("my old","our old")+renewal],
    [account,specific.replace("the concert","our concert")+renewal],
    [account,specific.replace("putting","changing")+renewal],
    [account,specific.replace("in the","on the")+renewal],
    [account,specific.replace("nickname","name")+renewal],
    [account,specific.replace("my old nickname","it")+renewal],
    [account.replace("concert program","concert program 17"),specific+renewal],
    [account.replace("old nickname","first name"),specific.replace("old nickname","name")+renewal],
    [account,specific+renewal+" I'm not ready to forgive you."],
  ]) {
    const f=companionFixture();
    try {
      f.seed("hurt",at(2),before);
      const baseline=await f.state(question,at(8));
      f.seed("attempt",at(6),after);
      const read=await f.state(question,at(8));
      expect(read.relationship.repair,after).toBe("unresolved");
      expect(read.relationship.trust,after).toBeLessThanOrEqual(baseline.relationship.trust);
      expect(read.reflection?.observations.map(o=>o.source.event_id),after).not.toContain("attempt");
    } finally {f.store.close();}
  }
});

test("renewed trust next to a named repair leaves other incidents open",async()=>{
  for (const second of [
    account.replace("concert program","dance program"),account.replace("my old nickname","my stage nickname"),
    "You hurt me over the canceled trip.",
  ]) for (const reply of [specific+renewal,renewal.trim()+" "+specific,specific+" I trust you."]) {
    const f=companionFixture();
    try {
      f.seed("a",at(1),account);
      f.seed("b",at(3),second);
      const baseline=await f.state(question,at(9));
      f.seed("gesture",at(6),reply);
      const partial=await f.state(question,at(9));
      expect(partial.relationship,reply).toMatchObject({repair:"unresolved",trust:baseline.relationship.trust});
      expect(partial.reflection?.observations.map(o=>o.source.event_id)).toEqual(["a","b","gesture"]);
      expect(partial.reflection?.observations.at(-1)?.signals).toEqual(["repair on one issue"]);
      expect(JSON.stringify(partial)).not.toMatch(/nickname|program|canceled trip/);
      f.seed("all",at(7),"I forgive you.");
      expect((await f.state(question,at(9))).relationship.repair).toBe("healing");
      f.remove("all");
      expect((await f.state(question,at(9))).reflection).toEqual(partial.reflection);
      f.remove("gesture");
      expect((await f.state(question,at(9))).reflection).toEqual(baseline.reflection);
    } finally {f.store.close();}
  }
});

test("a new concern outranks an acknowledgement no later than the concern",async()=>{
  for (const next of [5,6]) {
    const f=companionFixture();
    try {
      f.seed("a",at(1),account);
      f.seed("b",at(5),specific+renewal);
      f.seed("c",at(next),"You hurt me over the train tickets.");
      expect((await f.state(question,at(8))).relationship.repair).toBe("unresolved");
      f.remove("c");
      expect((await f.state(question,at(8))).relationship.repair).toBe("healing");
    } finally {f.store.close();}
  }
});
