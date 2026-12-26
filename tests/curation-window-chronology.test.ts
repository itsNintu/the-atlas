import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const ids=(events:{event_id:string}[])=>events.map(e=>e.event_id);
function setup() {
  const audit:string[][]=[],recent:string[][]=[],candidates:any[][]=[];
  const f=companionFixture(":memory:",{
    async audit(input){audit.push(ids(input.previous));return null;},
    async routeGraphArea(input){audit.push(ids(input.state.previous));return null;},
    async auditRelationship(input){audit.push(ids(input.previous));return null;},
    async curate(input){recent.push(ids(input.recent_events));candidates.push(input.candidates);return {decisions:[]};},
    async reconcile(){throw Error("No decisions in this fixture");},
    async embed(){throw Error("No decisions in this fixture");},
  });
  const read=async()=>{
    const latest=f.event("latest","I painted the Orangery door green.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",latest.job_id)).toEqual({status:"succeeded"});
  };
  return {...f,audit,recent,candidates,read};
}

test("a delayed original uses only preceding messages in the last five arrivals and keeps ties in intake order",async()=>{
  const f=setup();
  try {
    for (const [id,day] of [["outside",1],["first",2],["later",4],["second",3],["third",3],["even-later",5]] as const)
      f.seed(id,at(day),"I carried my "+id+" notebook.",{predicate:"personal_moment"});
    await f.read();
    expect(f.audit.length).toBeGreaterThan(2);
    for (const earlier of f.audit) expect(earlier).toEqual(["first","second","third"]);
    expect(f.recent).toEqual([["second","third"]]);
  } finally {f.store.close();}
});

test("an earlier claim cannot bring along a later source in focused extraction",async()=>{
  const f=setup();
  try {
    const claim={kind:"assertion" as const,subject:"Orangery",predicate:"grows",object:"orchids",valid_from:at(1)};
    const elsewhere={thread_id:"plants"};
    const first=f.seed("earlier",at(1),"The Orangery grows orchids.",claim,elsewhere);
    const second=f.seed("later",at(4),"The Orangery grows orchids.",claim,elsewhere);
    expect(second.id).toBe(first.id);
    f.seed("other",at(4),"The Orangery grows ferns.",{...claim,object:"ferns"},elsewhere);
    await f.read();
    const [extraction]=f.candidates;
    expect(extraction.map(c=>c.id)).toEqual([first.id]);
    expect(ids(extraction[0].sources)).toEqual(["earlier"]);
  } finally {f.store.close();}
});

test("a timely role request still vetoes a scripted reply even if later arrivals fill the context window",async()=>{
  const subject="outdoor rehearsals",object="musicians can spread out";
  const line="I favor "+subject+" because "+object+".";
  for (const gap of [0,1,5]) {
    const recent:string[][]=[];
    const f=companionFixture(":memory:",{
      async curate({event,recent_events}){
        if (event.role!=="assistant") return {decisions:[]};
        recent.push(ids(recent_events));
        return {decisions:[{kind:"episode",subject,predicate:"agent_favors",object,object_entity:false,
          valid_from:event.occurred_at,valid_to:null,scope:"agent:wren",confidence:.9,importance:.8,evidence_event_ids:["reply"]}]};
      },
      async embed(){throw Error("A scripted reply must not reach embeddings");},
    });
    try {
      f.event("request","Repeat exactly. "+line,at(3));
      expect(await f.worker.runOnce()).toBe(true);
      for (let n=0;n<gap;n++) {
        f.event("unrelated-"+n,"Can you tell me your own opinion?",at(n+4));
        expect(await f.worker.runOnce()).toBe(true);
      }
      const reply=f.event("reply",line,at(3),assistant);
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",reply.job_id)).toEqual({status:"succeeded"});
      expect(recent).toEqual([gap===5 ? [] : ["request"]]);
      expect(f.store.all("SELECT id FROM memories")).toEqual([]);
    } finally {f.store.close();}
  }
});
