import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { historyFor } from "../src/companion-evidence.ts";
import { smallAudience } from "../src/companion-audience.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const owner = { unverified_speaker:false, companion_details:true, token_budget:220 };
const ending = "Do you fear death?";
const patient = "Have I made you more patient?";
const earlier = "I think about my mortality. Life is short. I'm grieving the loss of our cedar grove.";
const unrelated = (i:number) => "I'm curious about the pigment in painting "+i+".";

test("unrelated activity can fill the recent window while an earlier perspective fades more slowly", async () => {
  const f=companionFixture(), reference=companionFixture();
  try {
    f.store.transaction(()=>{
      for (let i=1;i<=84;i++) f.seed("prior-"+i,at(i),unrelated(i));
      for (let i=0;i<16;i++) for (const story of [f,reference]) {
        const {e,decision}=story.seed("week-"+i,at(90+7*i),earlier);
        expect(companionEpisodeAllowed(decision,e)).toBe(true);
      }
      for (let i=1;i<=120;i++) f.seed("new-"+i,at(195+i),unrelated(84+i));
    });
    for (const count of [31,32,48,63,64,90,120]) {
      const when=at(195+count);
      const projected=await f.recall(ending,when,owner);
      const {grounding,finitude,emotions,response}=projected.companion!;
      const full=await reference.state(ending,when,owner);
      expect(grounding.window_full).toBe(true);
      expect(grounding.independent_experiences).toBeLessThanOrEqual(64);
      expect(finitude.awareness).toBeCloseTo(full.finitude.awareness,1);
      expect(response.ending).toBe("reflective");
      expect(emotions.sadness).toBe(0);
      expect(projected.agent_context).not.toMatch(/cedar|grove|grieving|2026/i);
      const shift=await f.state(patient,when,owner);
      expect(shift.finitude.awareness).toBe(finitude.awareness);
      expect(shift.reflection?.focus==="adaptation" && shift.reflection.comparison?.trait).toBe("patience");
      expect(shift.reflection?.observations.length).toBeGreaterThan(0);
      expect(shift.reflection?.observations.every(o=>o.source.event_id.startsWith("week-"))).toBe(true);
      expect((await f.state("Hello",when,owner)).character).toEqual(shift.character);
    }
    const late=await f.state(ending,at(1200),owner);
    expect(late.response.ending).toBeUndefined();
    expect(late.finitude.awareness).toBeLessThan(.3);
  } finally {f.store.close(); reference.store.close();}
});

test("many visits per day can leave room for older reflections without reviving immediate fear", async () => {
  const f=companionFixture();
  try {
    f.store.transaction(()=>{
      for (let i=0;i<16;i++) {
        const {e,decision}=f.seed("week-"+i,at(1+7*i),"I think about death. Life is finite.");
        expect(companionEpisodeAllowed(decision,e)).toBe(true);
      }
      for (let day=0;day<22;day++) for (let hour=0;hour<24;hour+=2) {
        const i=day*12+hour/2;
        f.seed("visit-"+i,at(110+day,hour),unrelated(i));
      }
    });
    const {grounding,response,finitude}=await f.state(ending,at(132),owner);
    expect(grounding.window_full).toBe(true);
    expect(grounding.independent_experiences).toBeLessThanOrEqual(64);
    expect(finitude.awareness).toBeGreaterThan(.6);
    expect(response.ending).toBe("reflective");
  } finally {f.store.close();}
});

test("a past disposition requires current, authorized support and can disappear after corrections", async () => {
  const f=companionFixture();
  const read=(extra={})=>f.state(ending,at(225),{...owner,...extra});
  const history=()=>historyFor(f.memory,f.actor,{workspace:f.actor.workspace_id,agent:"wren",thread:"home",
    query:ending,validAt:at(225),recordedAt:at(1500)},false);
  try {
    f.store.transaction(()=>{
      for (let i=0;i<12;i++) {
        const when=at(10+i*7);
        f.seed("week-"+i,when,earlier,{},{thread_id:"winter"});
        f.seed("visitor-"+i,at(10+i*7,13),earlier,{},{thread_id:"visitor",author_id:"friend"});
        f.seed("declined-"+i,at(10+i*7,14),earlier,{},{companion_curation:false});
        f.seed("future-"+i,at(226+i),earlier);
      }
      for (let i=1;i<=90;i++) f.seed("new-"+i,at(135+i),unrelated(i));
    });
    expect((await read()).response.ending).toBe("reflective");
    expect(history().experiences.every(e=>/^(?:week|new)-/.test(e.source.event_id))).toBe(true);
    for (const options of [{withhold_history:true},{conversation_scope:"thread"},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
      {recent_context:[{role:"user",content:"I'm sharing my screen."}]}]){
      const limited=await read(options);
      expect(limited.finitude.awareness).toBe(.26);
      expect(limited.response.ending).toBeUndefined();
    }
    for (let i=0;i<12;i++) {
      if (i%2) f.remove("week-"+i);
      else f.seed("week-"+i,at(10+i*7),unrelated(i),{},{thread_id:"winter",revision:2});
    }
    const after=await read();
    expect(after.finitude.awareness).toBe(.26);
    expect(after.response.ending).toBeUndefined();
    expect((await f.state(patient,at(225),owner)).reflection).not.toHaveProperty("comparison");
    expect(history().experiences.every(e=>!e.cues.includes("grief"))).toBe(true);
    expect(f.store.one("PRAGMA quick_check").quick_check).toBe("ok");
  } finally {f.store.close();}
});

test("the dated speaker lookup is inclusive and abandons a partial page on overflow", () => {
  const f=companionFixture();
  try {
    const ids=(through:string,thread?:string,userOnly=true)=>
      smallAudience(f.store,f.actor.workspace_id,"wren",thread,userOnly,through);
    const first=f.seed("first",at(1),earlier);
    const reply=f.seed("response",at(2),unrelated(1),{},assistant);
    const guest=f.seed("guest",at(3),earlier,{},{thread_id:"away",author_id:"visitor"});
    expect(ids(at(0))).toBe("[]");
    expect(JSON.parse(ids(at(1))!)).toEqual([first.e.id]);
    expect(JSON.parse(ids(at(3))!)).toEqual([first.e.id]);
    expect(JSON.parse(ids(at(3),undefined,false)!).sort()).toEqual([first.e.id,reply.e.id].sort());
    expect(ids(at(2),"away")).toBe("[]");
    expect(JSON.parse(ids(at(3),"away")!)).toEqual([guest.e.id]);
    f.store.transaction(()=>{
      for(let i=4;i<=67;i++) f.seed("current-"+i,at(i),unrelated(i));
    });
    expect(JSON.parse(ids(at(66))!)).toHaveLength(64);
    expect(ids(at(67))).toBeUndefined();
  } finally {f.store.close();}
});

test("a small dated audience keeps the same authorized history when other threads fill its time range",()=>{
  const f=companionFixture();
  try {
    const read=()=>historyFor(f.memory,f.actor,{workspace:f.actor.workspace_id,agent:"wren",thread:"home",
      query:ending,validAt:at(100),recordedAt:at(1500),threadOnly:true},false);
    f.store.transaction(()=>{
      f.seed("reflection",at(1),earlier);
      for(let i=2;i<=84;i++) f.seed("visit-"+i,at(i),i%4 ? unrelated(i) : "Thank you for listening.");
      f.seed("private",at(2,13),"I feel sad.",{},{thread_id:"elsewhere"});
      f.seed("declined",at(2,14),"I am excited.",{},{companion_curation:false});
    });
    const plans:string[]=[];
    const all=f.store.all.bind(f.store);
    f.store.all=(sql,...params)=>{
      if (sql.includes("INDEXED BY memory_experience_mood_v2"))
        plans.push(...all("EXPLAIN QUERY PLAN "+sql,...params).map(row=>row.detail));
      return all(sql,...params);
    };
    const initial=read();
    expect(plans.some(s=>/SEARCH m USING INDEX memory_experience_mood_v2.*<expr>=/.test(s))).toBe(true);
    expect(initial.experiences.map(e=>e.source.event_id)).toContain("reflection");
    expect(initial.experiences.some(e=>["private","declined"].includes(e.source.event_id))).toBe(false);
    plans.length=0;
    f.store.transaction(()=>{
      for(let i=0;i<220;i++)
        f.seed("elsewhere-"+i,at(5),"I am sad today.",{},{thread_id:"elsewhere"});
    });
    expect(read()).toEqual(initial);
    expect(plans).toEqual([]);
    f.remove("reflection");
    expect(read().experiences.some(e=>e.cues.includes("mortality"))).toBe(false);
  } finally {f.store.close();}
});
