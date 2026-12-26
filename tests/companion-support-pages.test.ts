import {expect,test} from "bun:test";
import {at,companionFixture,offline} from "./companion-fixture.ts";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";

const original="When I feel overwhelmed, please ask before offering advice.";
const alternate="When I'm nervous, listen first.";
const revision="From now on, when I'm nervous, listen first.";
const withdraw="I withdraw my request for listening when I feel overwhelmed.";
const episode={predicate:"support_preference"};
const ordinary={kind:"assertion" as const,subject:"Alex",predicate:"requests",object:"a listening response"};
const owner={unverified_speaker:false,companion_details:true};
const query="I feel overwhelmed.";

function history() {
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  const read=async(extra:Record<string,unknown>={})=>
    (await f.state(query,at(60),{...owner,...extra})).response.preference?.source.event_id;
  const fill=(assertion=false,count=assertion?8:24)=>f.store.transaction(()=>{
    for (let i=0;i<count;i++) {
      const name="Kai"+String.fromCharCode(97+Math.floor(i/26),97+i%26);
      const words="When I'm furious with "+name+", please listen before giving advice.";
      f.seed((assertion?"fact-":"other-")+i,at(8+Math.floor(i/24),i%24),words,assertion ? {...ordinary,object:words} : episode);
    }
  });
  return {...f,read,fill};
}

// A differently worded request can concern exactly the same situation.
// It need not be linked by a graph edge or share a word with this turn.
for (const assertion of [false,true]) {
  const kind=assertion?"assertion":"episode";
  for (const route of ["conflict","earlier","revision","named","omitted"]) {
    test("a crowded "+kind+" page cannot hide another request ("+route+")",async()=>{
      const f=history();
      try {
        f.seed("first",at(2),original,episode);
        f.fill(assertion);
        const before=(await f.recall(query,at(60),owner)).recorded_at;
        expect(await f.read()).toBe("first");
        await Bun.sleep(3);
        const words=route==="conflict" || route==="earlier" ? alternate : revision;
        f.seed("other",at(route==="earlier"?1:3),words,{...(assertion?ordinary:episode),valid_from:at(1)});
        if (route==="named") f.seed("stop",at(4),withdraw,episode);
        if (route==="omitted") {
          f.event("stop",withdraw,at(4));
          expect(await f.worker.runOnce()).toBe(true);
        }
        expect(await f.read({recorded_at:before})).toBe("first");
        expect(await f.read()).toBeUndefined();
        f.seed("again",at(40),"From now on, when I feel overwhelmed, please ask before offering advice.",episode);
        expect(await f.read()).toBe("again");
        f.remove("again");
        expect(await f.read()).toBeUndefined();
        f.remove("other");
        expect(await f.read()).toBe("first");
      } finally {f.store.close()}
    });
  }
}

test("a supplemental check cannot introduce a style or bypass the current audience",async()=>{
  const f=history();
  try {
    f.seed("other",at(2),revision,episode,{thread_id:"elsewhere"});
    f.fill();
    expect(await f.read()).toBeUndefined();
    f.seed("first",at(1),original,episode);
    expect(await f.read()).toBeUndefined();
    expect(await f.read({conversation_scope:"thread"})).toBe("first");
    f.event("visitor","Hello.",at(3),{thread_id:"elsewhere",author_id:"guest"});
    expect(await f.read()).toBe("first");
    expect(await f.read({companion_details:false})).toBeUndefined();
  } finally {f.store.close()}
});

test("only an eligible original can veto an old text match after raw expiry",async()=>{
  const f=history();
  try {
    f.seed("first",at(1),original,episode);
    f.seed("borrowed",at(2),revision,episode,{evidence_root_ids:["story:first"]});
    f.seed("partial",at(3),revision,episode,{metadata:{part_count:2}});
    f.seed("uncertain",at(4),revision,{...episode,confidence:.49});
    f.seed("expired",at(5),revision,{...episode,valid_to:at(6)});
    f.seed("other",at(7),revision,episode);
    f.fill();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='other'").content).toBeNull();
    expect(await f.read()).toBeUndefined();
    f.remove("other");
    expect(await f.read()).toBe("first");
  } finally {f.store.close()}
});

test("an invalid graph date cannot conceal a competing original outside the first page",async()=>{
  const f=history();
  try {
    const first=f.seed("first",at(1),original,episode);
    f.seed("other",at(2),alternate,{...episode,change:{type:"state_change",target_ids:[first.id]}});
    f.store.run("UPDATE memory_changes SET effective_at=? WHERE target_id=?",at(3),first.id);
    f.seed("repeat",at(6),original,{...episode,valid_from:at(1)});
    expect(await f.read()).toBeUndefined();
    f.fill();
    expect(await f.read()).toBeUndefined();
    f.remove("repeat");
    expect(await f.read()).toBeUndefined();
    f.remove("other");
    expect(await f.read()).toBe("first");
  } finally {f.store.close()}
});

for (const eligible of [true,false]) {
  const name=eligible?"only 24 eligible changes fit":"ineligible copies consume no space";
  test("the direct change window still protects a crowded match — "+name,async()=>{
    const f=history();
    try {
      const first=f.seed("first",at(1),original,episode);
      f.store.transaction(()=>{
        for (let i=0;i<25;i++) {
          const reason=eligible ? undefined : ["weak","borrowed","shared"][i%3];
          const change=f.seed("change-"+i,at(2,i),alternate,{...episode,confidence:reason==="weak" ? .49 : .9,
            change:{type:"state_change",target_ids:[first.id]}},reason==="borrowed"?{evidence_root_ids:["story:first"]}:{});
          if (reason==="shared") f.store.run("UPDATE memory_event_controls SET visibility='shared' WHERE event_pk=?",change.e.id);
        }
      });
      f.fill();
      expect(await f.read()).toBe(eligible?undefined:"first");
      f.seed("again",at(40),original,{...episode,valid_from:at(1)});
      expect(await f.read()).toBe(eligible?undefined:"again");
      f.remove("change-24");
      expect(await f.read()).toBe("again");
    } finally {f.store.close()}
  });
}

test("the review of crowded pages shares a limit and abstains on incomplete evidence",async()=>{
  const f=history();
  try {
    f.seed("first",at(1),original,episode);
    f.fill(false,24+128);
    f.fill(true,8+128);
    expect(await f.read()).toBeUndefined();
    f.remove("other-0");
    expect(await f.read()).toBe("first");
  } finally {f.store.close()}
});

test("a second representation found during review cannot replace the original citation",async()=>{
  const f=history();
  try {
    const first=f.seed("first",at(1),alternate,episode);
    const id=f.worker.apply(first.e,{...first.decision,...ordinary,object:alternate},
      undefined,"disabled",f.memory.authorize(f.actor,"wren"));
    f.fill();
    expect((await f.state(query,at(60),owner)).response.preference)
      .toMatchObject({style:"listen",source:{event_id:"first",memory_id:id}});
    f.seed("next",at(2),"When I'm nervous, please ask before offering advice.",
      {...episode,change:{type:"state_change",target_ids:[first.id]}});
    expect(await f.read()).toBeUndefined();
  } finally {f.store.close()}
});

for (const shared of [false,true]) {
  const kind=shared?"published withdrawal":"private request";
  test("a "+kind+" cannot borrow the visibility of another assertion on the same claim",async()=>{
    const f=history();
    try {
      f.seed("first",at(1),original,episode);
      const claim=shared ? {...ordinary,scope:"business:alex",predicate:"takes_back"} : ordinary;
      const update=f.seed("update",at(2),shared?"I withdraw my request for when I feel overwhelmed.":revision,claim);
      const repeat=f.seed("repeat",at(8),"I once described a listening response.",{...claim,valid_from:at(2)});
      expect(repeat.id).toBe(update.id);
      const read=async(day:number)=>(await f.state(query,at(day),owner)).response.preference?.source.event_id;
      expect(await read(5)).toBe(shared?undefined:"update");
      f.store.run("UPDATE memory_event_controls SET visibility=? WHERE event_pk=?",shared?"private":"shared",update.e.id);
      expect(await read(5)).toBe("first");
      expect(await read(10)).toBe("first");
    } finally {f.store.close()}
  });
}

test("a parallel assertion cannot outlive the replacement of its own statement",async()=>{
  const f=companionFixture(":memory:",{
    async curate({event}){
      const claim={kind:"episode" as const,scope:"agent:wren",subject:"speaker",...episode,
        object:event.content,object_entity:false,valid_from:event.occurred_at,valid_to:null,
        confidence:.9,importance:.6,evidence_event_ids:[event.event_id]};
      return {decisions:event.event_id==="first" ? [claim,{...claim,...ordinary,object:event.content}] : [claim]};
    },
    async reconcile({candidates}){
      const assessments=candidates.map((c:{id:string;predicate:string})=>({id:c.id,
        disposition:c.predicate===episode.predicate?"state_change":"unaffected"}));
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"}},
  });
  try {
    const question="How did I ask you to respond when I feel overwhelmed?";
    const report=async()=>(await f.state(question,at(8),owner)).recollections?.[0]?.source;
    const read=async()=>(await f.state(query,at(8),owner)).response.preference?.source.event_id;
    const put=async(id:string,words:string,day:number)=>{
      const job=f.event(id,words,at(day)).job_id!;
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).toBe("succeeded");
    };
    await put("first",original,1);
    expect(f.store.one("SELECT COUNT(*) n FROM memories").n).toBe(2);
    const witness=f.store.one("SELECT id FROM memories WHERE predicate='support_preference'").id;
    expect(await report()).toMatchObject({event_id:"first",memory_id:witness});
    await put("next","When I feel overwhelmed, listen first.",2);
    expect(await read()).toBe("next");
    expect((await report())?.event_id).toBe("next");
    f.seed("separate",at(3),original,{...ordinary,object:original});
    expect(await read()).toBeUndefined();
    expect(await report()).toBeUndefined();
    f.remove("separate");
    expect(await read()).toBe("next");
    f.remove("next");
    expect(await read()).toBe("first");
  } finally {f.store.close()}
});
