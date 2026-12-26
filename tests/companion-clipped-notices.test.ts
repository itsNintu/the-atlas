import {expect,test} from "bun:test";
import {historyFor} from "../src/companion-evidence.ts";
import {hash,now} from "../src/store.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const local={...owner,conversation_scope:"thread"};
const question="Where does Band rehearse in the amber attic?";
const fact={kind:"assertion" as const,subject:"Band",predicate:"practices_in",object:"amber attic"};
const passage="I rehearse brass scales in the amber attic with my band.";
const feeling="I am glad we could disagree about my plan.";
const wrap=(s:string)=>"<tool_result>"+s+" 🌲".repeat(900)+"</tool_result>";
const quoted=(s:string)=>"<tool_result>".padEnd(512-"</tool_result>".length,"z")+
  "</tool_result> I wrote this example. "+s;

test("the whole source decides if a fact or episode came from a machine envelope",async()=>{
  // The full event decides in both directions. A human explanation can
  // follow what appears to be a complete notice at the preview boundary.
  const examples:[boolean,(s:string)=>string][]=[
    [true, wrap],
    [true, s=>" ".repeat(600)+"[completion] "+s],
    [true, s=>" ".repeat(508)+"Command output:\n"+s],
    [true, s=>"[Alex] [kanban] Task t_"+"a".repeat(600)+" completed. "+s],
    [true, s=>"[IMPORTANT:"+" ".repeat(600)+"Background process completed. "+s],
    [true, s=>"Tool result:"+"\t".repeat(700)+"\n"+s],
    [true, s=>"<event-feed>"+s+"\0"+"x".repeat(700)+"</event-feed>"],
    [false, quoted],
    [false, s=>s+" My task is to explain every step.".repeat(100)],
  ];
  for(const [machine,body] of examples) {
    const f=companionFixture();
    try {
      const a=f.seed("fact",at(1),passage,fact);
      const b=f.seed("episode",at(2),feeling);
      // Simulate historical witnesses approved before the intake boundary.
      for(const {e} of [a,b])
        f.store.run("UPDATE memory_events SET content=? WHERE id=?",body(e.content),e.id);
      const verify=async()=>{
        for(const opts of [owner,local]) {
          const packet=await f.recall(question,at(7),opts);
          expect(packet.memories.map(m=>m.id)).toEqual(machine?[]:[a.id]);
          expect(JSON.stringify(packet)).not.toMatch(/content_clipped|<tool_result>|<event-feed>/);
          expect((await f.state("Hello",at(7),opts)).grounding.independent_experiences).toBe(machine?0:1);
        }
        const direct=historyFor(f.memory,f.actor,{workspace:f.actor.workspace_id,agent:"wren",thread:"home",
          validAt:at(7),recordedAt:now(),query:"Hello",details:true},false);
        expect(direct.experiences.map(e=>e.source.event_id)).toEqual(machine?[]:["episode"]);
      };
      await verify();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      await verify();
    } finally {f.store.close();}
  }
});

test("checking an ambiguous prefix stays inside the granted workspace, user scope and thread",async()=>{
  const f=companionFixture();
  try {
    const other=f.store.authenticate(f.store.bootstrap("Synthetic guest studio").token);
    f.memory.bind(other,other.id,"wren");
    f.memory.provision(f.actor,{agent_id:"jay",name:"Jay",token_hash:hash("synthetic-jay")});
    const jay=f.store.authenticate("synthetic-jay");
    const record=(person:typeof f.actor,agent_id:string,content:string)=>{
      const row=f.seed("same-key",at(2),passage,{...fact,scope:"user:alex"},{agent_id},person);
      f.store.run("UPDATE memory_events SET content=? WHERE id=?",content,row.e.id);
      return row;
    };
    const direct=record(jay,"jay",quoted(passage));
    const hidden=record(other,"wren",wrap(passage));
    const reads:string[]=[];
    const one=f.store.one.bind(f.store);
    f.store.one=(sql,...args)=>{
      if(sql.includes("SELECT role,author_id,content,metadata_json FROM memory_events")) reads.push(args[0]);
      return one(sql,...args);
    };
    expect((await f.recall(question,at(7),owner)).memories.map(m=>m.id)).toEqual([direct.id]);
    expect([...new Set(reads)]).toEqual([direct.e.id]);
    reads.length=0;
    f.store.run("UPDATE memory_events SET content=? WHERE id=?","[Task discussion] "+passage.repeat(100),direct.e.id);
    expect((await f.recall(question,at(7),owner)).memories.map(m=>m.id)).toEqual([direct.id]);
    expect(reads).toEqual([]);
    f.store.run("UPDATE memory_events SET content=? WHERE id=?",quoted(passage),direct.e.id);
    expect((await f.recall(question,at(7),owner,other)).memories).toEqual([]);
    expect([...new Set(reads)]).toEqual([hidden.e.id]);
    reads.length=0;
    expect((await f.recall(question,at(7),local)).memories).toEqual([]);
    expect((await f.recall(question,at(7),{...local,thread_id:"guest",unverified_speaker:true})).memories).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='user:alex' AND action='read'",f.actor.id);
    expect((await f.recall(question,at(7),owner)).memories).toEqual([]);
    expect(reads).toEqual([]);
  } finally {f.store.close();}
});

test("a SQLite prefix ending at NUL cannot certify an entire assistant report",async()=>{
  const f=companionFixture();
  try {
    const action="I am glad. I started asking you one question at a time.";
    const {e}=f.seed("report",at(1),action,{},assistant);
    const read=async()=> (await f.state("How did you change the way you work with me?",at(7),owner))
      .reflection?.observations.map(o=>o.source.event_id);
    expect(await read()).toEqual(["report"]);
    f.store.run("UPDATE memory_events SET content=? WHERE id=?",action+"\0 That was just a line from the play.",e.id);
    expect(await read()).toEqual([]);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await read()).toEqual([]);
  } finally {f.store.close();}
});
