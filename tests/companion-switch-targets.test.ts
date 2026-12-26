import {expect,test} from "bun:test";
import {relatedEpisode} from "../src/companion-contract.ts";
import {parseSupport} from "../src/companion-support.ts";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const episode={predicate:"support_preference"};
const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const cases=[
  {name:"advice",query:"I feel overwhelmed.",
    earlier:"When I feel overwhelmed, listen first.",
    other:"When I feel overwhelmed, please ask before offering advice.",
    swap:"When I feel overwhelmed, give me practical advice instead of just listening."},
  {name:"a cheer",query:"I just finished my project!",
    earlier:"When I finish a project, keep it low-key.",
    other:"When I finish a project, ask me what I'm proudest of.",
    swap:"Can we switch from quiet congratulations to a proper cheer every time I finish a project?"},
];

// These authored assessments ask to replace every offered earlier
// request. The worker must limit which actions can be offered at all,
// including a newer request encountered while processing an old message.
function history(disposition?:"duplicate"|"correction"|"retraction"|"conflict") {
  const offered:string[]=[];
  const f=companionFixture(":memory:",{
    async curate({event}){
      return {decisions:[{kind:"episode",scope:"agent:wren",subject:"speaker",...episode,object:event.content,
        object_entity:false,valid_from:event.occurred_at,valid_to:null,
        confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates}) {
      const assessments=candidates.map((c:{id:string;object:string;authority:{later:boolean};valid_from:string})=>{
        offered.push(c.object);
        if (disposition) return {id:c.id,disposition};
        return c.authority.later ? {id:c.id,disposition:"later_state_change",effective_at:c.valid_from} :
          {id:c.id,disposition:"state_change"};
      });
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"}},
  });
  const submit=async(text:string,day:number,error?:string)=>{
    const job=f.event("incoming",text,at(day)).job_id!;
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",job))
      .toEqual(error?{status:"retry",error_code:error}:{status:"succeeded",error_code:null});
    expect(f.store.one("SELECT count(*) n FROM memories WHERE predicate='support_preference'").n).toBe(error?1:2);
  };
  const read=async(query:string,day=7)=>(await f.state(query,at(day),owner)).response.preference?.style;
  const changes=()=>f.store.all("SELECT type,effective_at FROM memory_changes");
  return {...f,offered,submit,read,changes};
}

for (const {name,query,earlier,other,swap} of cases) {
  for (const reverse of [false,true]) {
    test("a switch to "+name+" keeps unrelated actions separate ("+(reverse?"newer first":"older first")+")",async()=>{
      const revision="From now on, "+other;
      expect(parseSupport(revision)).toMatchObject({revised:true,style:parseSupport(other)?.style});
      for (const [first,last,allowed] of [
        [other,swap,false],[revision,swap,false],[earlier,swap,true],[swap,other,true],[swap,revision,true],
      ] as const) {
        const f=history();
        try {
          const stored=reverse?last:first;
          f.seed("stored",at(reverse?3:1),stored,episode);
          await f.submit(reverse?first:last,reverse?1:3);
          expect(f.offered,first+" / "+last).toEqual(allowed?[stored]:[]);
          expect(f.changes()).toEqual(allowed?[{type:"state_change",effective_at:at(3)}]:[]);
          expect(await f.read(query,2)).toBe(parseSupport(first)?.style);
          expect(await f.read(query)).toBe(allowed?parseSupport(last)?.style:undefined);
          f.remove(reverse?"stored":"incoming");
          expect(await f.read(query)).toBe(parseSupport(first)?.style);
        } finally {f.store.close()}
      }
    });
  }

  test("a single claim repeated on both sides of a switch to "+name+" cannot be retired as a whole",async()=>{
    const f=history();
    try {
      const first=f.seed("first",at(1),earlier,episode);
      const again=f.seed("again",at(5),earlier,{...episode,valid_from:at(1)});
      expect(again.id).toBe(first.id);
      await f.submit(swap,3);
      expect(f.offered).toEqual([]);
      expect(f.changes()).toEqual([]);
      expect(await f.read(query,2)).toBe(parseSupport(earlier)?.style);
      expect(await f.read(query,4)).toBe(parseSupport(swap)?.style);
      expect(await f.read(query)).toBeUndefined();
      f.remove("again");
      expect(await f.read(query)).toBe(parseSupport(swap)?.style);
    } finally {f.store.close()}
  });
}

test("an opposing action needs ordered source dates for a named switch",()=>{
  const f=companionFixture();
  try {
    const {earlier,swap}=cases[0];
    const old=f.seed("old",at(1),earlier,episode);
    const change=f.seed("switch",at(3),swap,episode);
    const prior=(...times:(string|undefined)[])=>({predicate:episode.predicate,subject:"speaker",object:earlier,
      supports:times.map(occurred_at=>({...old.e,occurred_at}))});
    const related=(...times:(string|undefined)[])=>relatedEpisode(change.decision,prior(...times),change.e);
    expect(related(at(1),at(2))).toBe(true);
    expect(related(at(1),at(3))).toBe(false);
    expect(related(at(2),at(4))).toBe(false);
    expect(related(at(1),undefined)).toBe(false);
    expect(related(undefined)).toBe(false);
    expect(related("unknown")).toBe(false);
    expect(relatedEpisode(change.decision,prior(at(2)),{...change.e,occurred_at:undefined})).toBe(false);
  } finally {f.store.close()}
});

test("a later explicit revision can replace a third action despite naming an alternative",async()=>{
  const {other,swap,query}=cases[0];
  const revised=swap.replace("instead of","from now on instead of");
  expect(parseSupport(revised)).toMatchObject({style:"advise",revised:true,replaces:"listen"});
  const f=history();
  try {
    f.seed("old",at(1),other,episode);
    await f.submit(revised,3);
    expect(f.offered).toEqual([other]);
    expect(f.changes()).toEqual([{type:"state_change",effective_at:at(3)}]);
    expect(await f.read(query)).toBe("advise");
  } finally {f.store.close()}
});

test("direct changes also reject a target outside the named switch",async()=>{
  const {other,swap,query}=cases[0];
  const supplied:string[]=[];
  const f=companionFixture(":memory:",{
    async curate({candidates,event}) {
      supplied.push(...candidates.map((c:{id:string})=>c.id));
      return {decisions:[{kind:"episode",scope:"agent:wren",subject:"speaker",...episode,object:event.content,
        object_entity:false,valid_from:event.occurred_at,valid_to:null,
        confidence:.9,importance:.6,evidence_event_ids:[event.event_id],
        change:{type:"state_change",target_ids:supplied}}]};
    },
    async embed(){return {vectors:[],model:"disabled"}},
  });
  try {
    const first=f.seed("other",at(1),other,episode);
    const job=f.event("swap",swap,at(3)).job_id!;
    expect(await f.worker.runOnce()).toBe(true);
    expect(supplied).toEqual([first.id]);
    expect(f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",job))
      .toEqual({status:"retry",error_code:"curator_target_violation"});
    expect(f.store.all("SELECT type FROM memory_changes")).toEqual([]);
    expect((await f.state(query,at(7),owner)).response.preference?.source.event_id).toBe("other");
  } finally {f.store.close()}
});

for (const disposition of ["duplicate","correction","retraction"] as const) {
  test("an earlier source cannot retire a later preference as "+disposition,async()=>{
    const {earlier,other,swap,query}=cases[0];
    for (const source of [swap,earlier]) {
      const f=history(disposition);
      try {
        f.seed("later",at(3),other,episode);
        await f.submit(source,1,disposition==="duplicate"?"curator_target_violation":"curator_time_violation");
        expect(f.offered).toEqual([other]);
        expect(f.changes()).toEqual([]);
        expect(await f.read(query)).toBe("ask_first");
      } finally {f.store.close()}
    }
  });
}

test("requests, named alternatives and withdrawals are distinct even within one occasion",async()=>{
  const {earlier,other,swap}=cases[0];
  for (const [original,incoming] of [
    [earlier,other],[earlier,swap],[swap,"When I feel overwhelmed, give me practical advice."],
    [earlier,"I withdraw my request for listening when I feel overwhelmed."],
    [earlier,"From now on, when I feel overwhelmed, listen first."],
    ["I withdraw my request for when I feel overwhelmed.","I withdraw my request for listening when I feel overwhelmed."],
  ]) {
    const f=history("duplicate");
    try {
      f.seed("old",at(1),original,episode);
      await f.submit(incoming,3,"curator_target_violation");
      expect(f.offered).toEqual([original]);
      expect(f.changes()).toEqual([]);
    } finally {f.store.close()}
  }
});

test("equivalent words can still be duplicates, and conflicting actions can be compared in either order",async()=>{
  const {earlier,other,swap,query}=cases[0];
  for(const [first,last] of [[earlier,"Please listen first whenever I feel overwhelmed."],[swap,swap.replace("give","please give")]]) {
    const f=history("duplicate");
    try {
      f.seed("old",at(1),first,episode);
      await f.submit(last,3);
      expect(f.offered).toEqual([first]);
      expect(f.changes()).toEqual([{type:"superseded",effective_at:at(3)}]);
      expect(await f.read(query)).toBe(parseSupport(first)?.style);
      f.remove("incoming");
      expect(await f.read(query)).toBe(parseSupport(first)?.style);
    } finally {f.store.close()}
  }
  for (const day of [1,4]) {
    const f=history("conflict");
    try {
      f.seed("stored",at(3),other,episode);
      await f.submit(earlier,day);
      expect(f.offered).toEqual([other]);
      expect(f.changes().map(c=>c.type)).toEqual(["conflict","conflict"]);
      expect(await f.read(query)).toBeUndefined();
    } finally {f.store.close()}
  }
});

for (const disposition of ["correction","retraction"] as const) {
  test("a direct "+disposition+" needs every surviving statement to precede the change",async()=>{
    const {earlier,other,query}=cases[0];
    for (const extra of [2,3,5]) {
      const f=history(disposition);
      try {
        const old=f.seed("old",at(1),earlier,episode);
        const repeat=f.seed("repeat",at(extra),earlier,{...episode,valid_from:at(1)});
        expect(repeat.id).toBe(old.id);
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='repeat'").content).toBeNull();
        await f.submit(other,3,extra<3?undefined:"curator_time_violation");
        expect(f.offered).toEqual([earlier]);
        expect(f.changes()).toEqual(extra<3?[{type:disposition,effective_at:at(3)}]:[]);
        expect(await f.read(query)).toBe(extra<3?"ask_first":"listen");
      } finally {f.store.close()}
    }
  });
}
