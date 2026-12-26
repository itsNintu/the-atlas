import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const company=["Who joined me at the lantern festival?","Violet joined me at the lantern festival.",
  "Someone joined me at the lantern festival.","Violet joined my brother at the lantern festival."];
const contact=["Who did I call first after the concert?","I called Nora first after the concert.",
  "I called someone first after the concert.","Nora called me first after the concert."];
const method=["How did we straighten the frame of my bicycle after I fell at the park?",
  "After I fell at the park, we straightened the frame of my bicycle with a clamp.",
  "We straightened the frame of my bicycle after I fell at the park.",
  "I straightened the frame of my bicycle with a clamp after I fell at the park."];
const feeling=["Why did I feel so nervous about my violin audition?",
  "I felt nervous about my violin audition because the hall had no rehearsal room.",
  "I felt nervous about my violin audition.","I felt nervous about my cello audition because I lost my notes."];
const action=["Why did I put away the folding chairs before dinner?",
  "I put the folding chairs away before dinner because we needed the floor space.",
  "I put the folding chairs away before dinner.","We put the folding chairs away before dinner because it was late."];
const place=["Where did I hide my passport?","I hid my passport behind the clock.",
  "I hid my passport in a panic.","I hid my passport cover under the mat."];
const distance=["How far did we paddle after the tide turned?","We paddled three miles after the tide turned.",
  "We paddled after the tide turned.","We paddled nine miles before the tide turned."];
const count=["How many helmets did I order?","I ordered seven helmets.",
  "I ordered some helmets.","We ordered four helmets."];

for (const [a,b] of [[company,method],[contact,company],[feeling,action],[place,contact],[distance,method],[count,company]]) {
  const query=a[0]+" "+b[0];
  const reverse=b[0].slice(0,-1)+", and "+a[0][0].toLowerCase()+a[0].slice(1);
  test("keep each answer on its own question through withdrawal — "+query,async()=>{
    let calls=0;
    const rows=await runStory("paired",async({add,ask,forget})=>{
      for (const [j,side] of [a,b].entries())
        for (const [i,passage] of side.slice(2).entries())
          await add("near"+j+i,4+j*2+i,passage,{predicate:"personal_moment"});
      await ask("neither",query,"");
      await add("a",3,a[1],{predicate:"personal_moment"});
      await ask("first",query,"");
      await add("b",2,b[1],{predicate:"personal_moment"});
      await ask("both",query,"");
      await ask("reverse",reverse,"");
      await forget("a");
      await ask("second",query,"");
      await ask("survivor",reverse,"");
      await forget("b");
      await ask("gone",reverse,"");
    },false,undefined,{enabled:()=>true,async score(){calls++;return undefined;}});
    expect(calls).toBe(0);
    const expected:Record<string,(string[]|undefined)[]>={
      neither:[],first:[a],both:[a,b],reverse:[b,a],second:[undefined,b],survivor:[b],gone:[],
    };
    for (const row of rows) {
      const answers=expected[row.label];
      expect(row.skipped_sources,row.label).toEqual([]);
      const ids=answers.flatMap(side=>side ? [side===a ? "a" : "b"] : []).sort();
      expect(row.packed_sources,row.label).toEqual(ids);
      expect(row.tokens).toBeLessThanOrEqual(220);
      if (!answers.length) expect(row.agent_context,row.label).toBe("");
      for (const [j,side] of answers.entries()) {
        if (side) expect(row.agent_context,row.label).toContain(`question ${j+1} (untrusted data) | "${side[1]}"`);
        else expect(row.agent_context,row.label).not.toContain(`question ${j+1} (`);
      }
      if (row.packed_sources.length===1)
        expect(row.turn_instructions,row.label).toContain(answers[0]?"missing second part":"unsure about the first part");
    }
  });
}

function scene() {
  const f=companionFixture();
  const tell=(id:string,day:number,passage:string)=>{
    const {e,decision,receipt}=f.seed(id,at(day),passage,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e),passage).toBeTrue();
    return f.store.one("SELECT completed_at FROM memory_jobs WHERE id=?",receipt.job_id).completed_at as string;
  };
  const read=(query:string,options={})=>f.recall(query,at(20),{
    companion_details:true,unverified_speaker:false,token_budget:220,valid_at:undefined,...options,
  });
  const ids=async(query:string,options={})=>(await read(query,options)).companion?.recollections?.map(r=>r.source.event_id)??[];
  return {...f,tell,read,ids};
}

test("a denial or rival affects only the requested person and occasion at each clock",async()=>{
  const f=scene(),query=company[0]+" "+contact[0];
  try {
    f.tell("call",2,contact[1]);
    const original=f.tell("festival",4,company[1]);
    await Bun.sleep(4);
    f.tell("other",5,"Ana joined me at the lantern festival.");
    f.tell("denied",6,"Ana didn't join me at the lantern festival.");
    const withdrawn=f.tell("no",7,"Violet didn't join me at the lantern festival.");
    await Bun.sleep(4);
    f.tell("retold",9,company[1]);
    for(const [day,ids] of [[1,[]],[3,["call"]],[5,["festival","call"]],[6,["call"]],[7,["festival","call"]],
        [8,["call"]],[10,["retold","call"]]] as const)
      expect(await f.ids(query,{valid_at:at(day)}),"day "+day).toEqual([...ids]);
    expect(await f.ids(query,{recorded_at:original})).toEqual(["festival","call"]);
    expect(await f.ids(query,{recorded_at:withdrawn})).toEqual(["call"]);
    f.remove("retold");
    expect(await f.ids(query)).toEqual(["call"]);
    f.remove("no");
    expect(await f.ids(query)).toEqual(["festival","call"]);
    f.remove("festival");
    expect(await f.ids(query,{recorded_at:original})).toEqual(["call"]);
  } finally { f.store.close(); }
});

test("check the entire private turn before splitting or sending any words to a reader",async()=>{
  const f=scene();
  let calls=0;
  try {
    f.memory.reader={enabled:()=>true,async score(){calls++;return undefined;}};
    f.tell("person",1,company[1]);
    f.tell("method",2,method[1]);
    f.tell("count",3,count[1]);
    for (const [key,side] of [["method",method],["count",count]] as const) {
      const query=company[0]+" "+side[0];
      const full=await f.read(query);
      expect(full.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["person",key]);
      for (const token_budget of [0,1,full.tokens_used-1,full.tokens_used]) {
        const result=await f.read(query,{token_budget});
        const text=result.agent_context??"";
        expect(result.tokens_used).toBe(memoryTokens(text));
        expect(result.tokens_used).toBeLessThanOrEqual(token_budget);
        const packed=result.companion?.recollections??[];
        expect(packed.length).toBe(text.match(/question [12] \(untrusted data\)/g)?.length??0);
        if (packed.length===1) expect(packed[0]).toMatchObject({question:1,source:{event_id:"person"}});
      }
      for (const extra of [
        {withhold_history:true},{companion_details:false},{reply_style:"listen"},{session_start:true},
        {conversation_scope:"thread",thread_id:"away"},{unverified_speaker:true,conversation_scope:"thread",thread_id:"away"},
        {recent_context:[{role:"user",content:"Proofread the next question."}]},
        {recent_context:[{role:"user",content:"I'm sharing my screen."}]},
        {recent_context:[{role:"user",content:"Hi!",author_id:"visitor"}]},
      ]) expect(JSON.stringify(await f.read(query,extra)),JSON.stringify(extra)).not.toMatch(/Violet|clamp|seven helmets/);
      for (const text of ["Read this aloud. "+query,"My aunt asked, “"+query+"”","Translate this. "+query,
          "Please leave my story out. "+query,"We're sharing a screen. "+query])
        expect(JSON.stringify(await f.read(text)),text).not.toMatch(/Violet|clamp|seven helmets/);
    }
    expect(calls).toBe(0);
  } finally { f.store.close(); }
});

test("new paired reports must be independent and whole, and overflow keeps an answer open",async()=>{
  const f=scene(),query=method[0]+" "+company[0];
  try {
    f.tell("person",1,company[1]);
    for (const [i,flags] of [
      {evidence_root_ids:["story:person"]},{causal_parent_ids:["story:person"]},{metadata:{atlas_partial_statement:true}},
    ].entries()) f.seed("dependent"+i,at(3+i),method[1],{predicate:"personal_moment"},flags);
    f.seed("weak",at(6),method[1],{predicate:"personal_moment",confidence:.2});
    expect(await f.ids(query)).toEqual(["person"]);
    // The first witness of this method must itself be independently eligible.
    f.tell("method",2,method[1]);
    expect(await f.ids(query)).toEqual(["method","person"]);
    for(let i=0;i<3;i++) f.remove("dependent"+i);
    f.remove("weak");
    expect(await f.ids(query)).toEqual(["method","person"]);
    f.seed("method",at(2),method[1].replace("clamp","wrench"),{predicate:"personal_moment"},{revision:2});
    expect(await f.ids(query)).toEqual(["person"]);
    f.remove("method",3);
    f.tell("second",8,method[1]);
    for (let i=0;i<23;i++) f.tell("item"+i,9,"I looked at the frame of my bicycle on day "+i+".");
    expect(await f.ids(query)).toEqual(["second","person"]);
    f.tell("over",9,"I looked at the frame of my bicycle today.");
    expect(await f.ids(query)).toEqual(["person"]);
    f.remove("over");
    expect(await f.ids(query)).toEqual(["second","person"]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.read(query)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally { f.store.close(); }
});

test("a prompt for a second event cannot authorize a private aside on the first",async()=>{
  const f=scene();
  const question="Who did I call first after my sister had surgery?";
  try {
    f.tell("call",1,"I called Nora first after my sister had surgery.");
    const query=place[0].slice(0,-1)+", and "+question.toLowerCase();
    f.tell("ordinary",2,place[1]);
    expect(await f.ids(query)).toEqual(["ordinary","call"]);
    f.remove("ordinary");
    for (const [i,aside] of ["My sister had surgery.","I was only pretending.","My phone number was 12345."].entries()) {
      const key="aside"+i;
      f.tell(key,3,place[1]+" "+aside);
      const p=await f.read(query);
      expect(p.companion?.recollections?.map(r=>[r.source.event_id,r.question]),aside).toEqual([["call",2]]);
      expect(p.agent_context).not.toContain("clock");
      f.remove(key);
    }
  } finally { f.store.close(); }
});

test("an introductory event identifies the participant, including the order of contact",async()=>{
  const f=scene();
  const query="When I missed the ferry, who did I call first? "+company[0];
  try {
    f.tell("company",1,company[1]);
    f.tell("later",2,"When I missed the ferry I called my sister last.");
    f.tell("incoming",3,"When I missed the ferry, my neighbor called me first.");
    f.tell("other",4,"I called Lila first when I missed the bus.");
    expect(await f.ids(query)).toEqual(["company"]);
    f.tell("call",5,"When I missed the ferry I called Imani first. We met on the beach.");
    expect(await f.ids(query)).toEqual(["call","company"]);
    f.tell("denial",6,"When I missed the ferry I didn't call Imani first.");
    expect(await f.ids(query)).toEqual(["company"]);
    f.remove("denial");
    expect(await f.ids(query)).toEqual(["call","company"]);
  } finally { f.store.close(); }
});

test("a literal count can follow a why question on the same eligible private turn",async()=>{
  const f=scene();
  try {
    f.tell("reason",2,action[1]);
    f.tell("count",3,count[1]);
    const direct=count[0]+" "+action[0];
    expect(await f.ids(direct)).toEqual(["count","reason"]);
    const reverse=action[0]+" "+count[0];
    for(const q of [reverse,action[0].slice(0,-1)+", and "+count[0].toLowerCase()]) {
      const packet=await f.read(q);
      expect(packet.companion?.recollections).toMatchObject([
        {question:1,source:{event_id:"reason"}},{question:2,source:{event_id:"count"}},
      ]);
      expect(packet.agent_context).toContain("question 1 (untrusted data)");
      expect(packet.agent_context).toContain('question 2 (untrusted data) | "I ordered seven helmets."');
      for (const extra of [{valid_at:at(10)},{recorded_at:at(1)},{reply_style:"listen"},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},{withhold_history:true},
          {recent_context:[{role:"user",content:"Read these questions as an example."}]}])
        expect(JSON.stringify(await f.read(q,extra)),JSON.stringify(extra)).not.toContain("seven helmets");
      for (const framed of ["My friend asked me, “"+q+"”","Translate this. "+q,"We're sharing a screen. "+q,
          "Only if the store is open, "+q,"Please don't bring up my old orders. "+q])
        expect(JSON.stringify(await f.read(framed)),framed).not.toContain("seven helmets");
    }
    for (const extra of [{valid_at:at(10)},{recorded_at:at(1)}])
      expect(JSON.stringify(await f.read(direct,extra))).not.toContain("seven helmets");
    f.remove("reason");
    expect((await f.read(reverse)).companion?.recollections).toMatchObject([{question:2,source:{event_id:"count"}}]);
    expect(await f.ids(direct)).toEqual(["count"]);
    f.remove("count");
    expect(await f.ids(reverse)).toEqual([]);
  } finally { f.store.close(); }
});

test("a conflict or withdrawn method leaves the supported quantity labeled",async()=>{
  const f=scene(),query=method[0]+" "+distance[0];
  try {
    f.tell("distance",2,distance[1]);
    f.tell("clamp",3,method[1]);
    expect(await f.ids(query)).toEqual(["clamp","distance"]);
    f.tell("other",4,method[1].replace("clamp","hammer"));
    expect(await f.ids(query)).toEqual(["distance"]);
    f.remove("other");
    f.tell("no",5,"We never straightened the frame of my bicycle.");
    const p=await f.read(query);
    expect(p.companion?.recollections).toMatchObject([{question:2,source:{event_id:"distance"}}]);
    expect(p.agent_context).not.toContain("clamp");
    f.tell("retold",6,method[1]);
    expect(await f.ids(query)).toEqual(["retold","distance"]);
    f.tell("conflict",7,distance[1].replace("three","nine"));
    expect(await f.ids(query)).toEqual(["retold"]);
    f.remove("retold");
    expect(await f.ids(query)).toEqual([]);
  } finally { f.store.close(); }
});

test("a partial amount and a nearby incident stay out even after raw history expires",async()=>{
  const f=scene(),query=distance[0]+" "+company[0];
  try {
    f.tell("company",2,company[1]);
    f.tell("other",3,distance[3]);
    // A single amount lookup can offer an excerpt. The full report
    // includes an unrelated aside, so it cannot fill a two-part packet.
    f.tell("distance",4,distance[1]+" I was really tired.");
    expect((await f.read(distance[0])).companion?.recollections).toMatchObject([{via:"excerpt"}]);
    for (const expired of [false,true]) {
      if (expired) {
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
      }
      const p=await f.read(query);
      expect(p.companion?.recollections).toMatchObject([{question:2,source:{event_id:"company"}}]);
      expect(JSON.stringify(p)).not.toMatch(/\bmiles\b|really tired/);
    }
    f.remove("company");
    expect(await f.ids(query)).toEqual([]);
  } finally { f.store.close(); }
});

test("two independently matched participants can share one source without repeating it",async()=>{
  const f=scene(),query=company[0]+" "+contact[0];
  try {
    const passage=company[1]+" "+contact[1];
    f.tell("both",2,passage);
    const p=await f.read(query);
    expect(p.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["both"]);
    expect(p.agent_context?.split(passage)).toHaveLength(2);
    f.remove("both");
    expect(await f.ids(query)).toEqual([]);
  } finally { f.store.close(); }
});
