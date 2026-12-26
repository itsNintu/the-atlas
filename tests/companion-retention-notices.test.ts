import { expect, test } from "bun:test";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const old="2001-01-01T00:00:00.000Z";
const owner={unverified_speaker:false,companion_details:true};
const action="I am glad. I started listening to you before giving advice.";
const discussion="I am glad. I started asking you one question at a time.";

test("raw expiry never promotes a legacy machine envelope to an assistant experience or curation support",async()=>{
  const f=companionFixture();
  try {
    // Intake rejects a machine envelope today. Simulate a historical store
    // in which one of these events already had a verbatim memory support.
    expect(()=>f.event("rejected",action,at(1),{...assistant,metadata:{type:"tool_result"}}))
      .toThrow("Automatic status/delivery notification");
    const legacy=f.seed("notice",at(2),action,{},assistant);
    f.store.run("UPDATE memory_events SET metadata_json=? WHERE id=?",
      JSON.stringify({type:"tool_result",atlas_complete_episode:1,transient:"synthetic payload"}),legacy.e.id);
    const actual=f.seed("direct",at(3),discussion,{},
      {...assistant,metadata:{tool_calls:[],message_id:"synthetic payload",conversation_audience:"agent"}});
    const check=async()=>{
      const state=await f.state("How did you change the way you work with me?",at(7),owner);
      expect(state.reflection?.observations.map(o=>o.source.memory_id)).toEqual([actual.id]);
      expect(f.memory.communicationSupport(legacy)).toEqual([]);
      expect(f.memory.communicationSupport(actual).map(s=>s.event_id)).toEqual(["direct"]);
    };
    await check();
    f.store.run("UPDATE memory_events SET accepted_at=?",old);
    for(let pass=0;pass<2;pass++) {
      f.memory.retain();
      await check();
      expect(f.store.one("SELECT content,metadata_json FROM memory_events WHERE id=?",legacy.e.id))
        .toEqual({content:null,metadata_json:'{"type":"automatic_status"}'});
    }
    expect(()=>f.memory.reprocess(f.actor,"wren",legacy.receipt.job_id,1,"owner_review"))
      .toThrow("Automatic status/delivery notification");
    expect(f.memory.reviewAdmission(f.actor,"wren",legacy.receipt.job_id,legacy.id,1,
      "automatic_notification_owner_exclusion").demoted).toBe(true);
    f.remove("notice");
    expect(f.store.one("SELECT metadata_json FROM memory_events WHERE id=?",legacy.e.id).metadata_json).toBeNull();
  } finally {f.store.close();}
});

test("retention checks full original messages, attribution and metadata across batches before erasure",()=>{
  const f=companionFixture();
  try {
    const markers=[
      {type:"execution_output"}, {display_kind:"internal_notification"},
      {boundary:"generated_notification",notification_source:"completion"},
      {tool_calls:[{name:"synthetic payload"}]}, {}, {}, {type:"event_feed"},
    ];
    const expected=new Map<string,unknown>();
    for(let i=0;i<70;i++) {
      const role=["assistant","inter_agent","user"][i%3];
      const {e}=f.seed("legacy-"+i,at(2),"Synthetic conversation "+i,{},
        {role,author_id:role==="user"?"alex":"agent:wren"});
      const audience=role==="user"?{}:{conversation_audience:i%2?"agent":"thread"};
      const metadata={...markers[i%7],...audience,transient:"synthetic payload",atlas_complete_episode:1};
      const content=i%7===4?"<tool_result>"+"passage ".repeat(2000)+"</tool_result>":
        i%7===6?null:e.content;
      f.store.run("UPDATE memory_events SET content=?,author_id=?,metadata_json=?,accepted_at=? WHERE id=?",
        content,i%7===5?"native:notification:heartbeat":e.author_id,JSON.stringify(metadata),old,e.id);
      expected.set(e.id,{type:"automatic_status",...audience});
    }
    const speech="I am relieved. The task result matters to me after the background process completes.";
    const metadata={tool_calls:[],type:"message",boundary:"input"};
    expect(()=>f.event("marked",speech,at(3),{metadata:{...metadata,notification_source:"completion"}}))
      .toThrow("Automatic status/delivery notification");
    const real=f.seed("real",at(3),speech,{},{metadata});
    f.store.run("UPDATE memory_events SET accepted_at=? WHERE id=?",old,real.e.id);
    expected.set(real.e.id,{atlas_complete_episode:1});
    f.memory.retain();
    f.memory.retain();
    const retained=f.store.all("SELECT id,content,metadata_json FROM memory_events");
    expect(retained).toHaveLength(expected.size);
    for(const row of retained) {
      expect(row.content).toBeNull();
      expect(JSON.parse(row.metadata_json)).toEqual(expected.get(row.id));
    }
  } finally {f.store.close();}
});

test("a long expiry backlog drains in bounded passes and retained controls are not recounted",()=>{
  const f=companionFixture();
  try {
    for(let i=0;i<262;i++) f.seed("message-"+i,at(2),"I found a shell by the creek.");
    f.event("gone","",at(3),{operation:"delete",...assistant,metadata:{conversation_audience:"thread"}});
    f.store.run("UPDATE memory_events SET accepted_at=?",old);
    f.store.run("UPDATE memory_events SET metadata_json=? WHERE event_id='message-260'",
      JSON.stringify({type:"execution_output",temporary:"synthetic payload"}));
    expect(f.memory.retain()).toBe(256);
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(6);
    expect(f.memory.retain()).toBe(7);
    expect(f.memory.retain()).toBe(0);
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    expect(f.store.one("SELECT metadata_json FROM memory_events WHERE event_id='gone'").metadata_json).toBeNull();
    expect(f.store.one("SELECT visibility FROM memory_event_controls c JOIN memory_events e ON c.event_pk=e.id WHERE event_id='message-260'"))
      .toEqual({visibility:"excluded"});
  } finally {f.store.close();}
});

test("expiry still respects cutoff, reset, capture and job fences and clears tool and tombstone metadata",()=>{
  const f=companionFixture();
  try {
    const marker='{"type":"execution_output","temporary":"synthetic payload"}';
    const protectedIds=["queued","running","retry","failed","captured","prior-epoch","fresh"];
    for(const key of [...protectedIds,"tool"]) {
      const {e}=f.seed(key,at(1),action,{},assistant);
      f.store.run("UPDATE memory_events SET accepted_at=?,metadata_json=? WHERE id=?",
        key==="fresh"?"2099-01-01T00:00:00.000Z":old,marker,e.id);
      if(key==="prior-epoch") f.store.run("UPDATE memory_events SET reset_epoch=reset_epoch+1 WHERE id=?",e.id);
      else if(key==="tool" || key==="captured") {
        f.store.run("UPDATE memory_events SET status='captured',role=? WHERE id=?",key==="tool"?"tool":"assistant",e.id);
        f.store.run("UPDATE memory_jobs SET status='skipped' WHERE id=?",e.job_id);
      } else if(key!=="fresh") f.store.run("UPDATE memory_jobs SET status=? WHERE id=?",key,e.job_id);
    }
    f.event("tombstone","",at(1),{operation:"delete",metadata:JSON.parse(marker)});
    f.store.run("UPDATE memory_events SET accepted_at=? WHERE event_id='tombstone'",old);
    f.memory.retain();
    const source=(key:string)=>f.store.one("SELECT content,metadata_json FROM memory_events WHERE event_id=?",key);
    for(const key of protectedIds) expect(source(key)).toEqual({content:action,metadata_json:marker});
    for(const key of ["tool","tombstone"]) expect(source(key)).toEqual({content:null,metadata_json:null});
  } finally {f.store.close();}
});
