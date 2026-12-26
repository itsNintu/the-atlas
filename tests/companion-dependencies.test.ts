import { expect, test } from "bun:test";
import { conversationRead, sourceConversation } from "../src/recall-conversation.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const home = { thread_id: "home" };
const elsewhere = { thread_id: "garden" };
const guest = { ...elsewhere, author_id: "visitor" };
const reply = { ...elsewhere, ...assistant };
const question = "Where is the folding chair?";
const chair = (object: string) => ({ kind: "assertion" as const, subject: "Folding chair", predicate: "stored_in", object });
const roots = (...evidence_root_ids: string[]) => ({ evidence_root_ids });
const after = (...causal_parent_ids: string[]) => ({ causal_parent_ids });
const future = "9999-12-31T23:59:59.999Z";
type Fixture = ReturnType<typeof companionFixture>;
const read = (f: Fixture, clock = future) =>
  conversationRead(f.store,f.actor.workspace_id,"wren",guest.thread_id,clock,true,true,true);

test("an explicit reference preserves the intermediate speaker even when every root was borrowed",async()=>{
  const f=companionFixture();
  try {
    const base=f.seed("letter",at(1),"I trust you.",{}, {...guest,...roots("shared-proof")});
    const third=f.seed("owner-copy",at(2),"I feel grateful.",{},roots("shared-proof"));
    const privateCopy=f.seed("citation",at(3),"The folding chair is in the secret locker.",chair("secret locker"),
      {...guest,...roots("story:owner-copy")});
    const direct=f.seed("local-copy",at(3),"The folding chair is on the train.",chair("the train"),
      {...guest,...roots("story:letter")});
    expect(privateCopy.e.roots_json).toBe(direct.e.roots_json);
    const ids=()=>f.recall(question,at(12),elsewhere).then(r=>r.memories.map(m=>m.id));
    expect(await ids()).toEqual([direct.id]);
    const edited=f.seed("citation",at(4),"The folding chair is in the secret cabinet.",chair("secret cabinet"),
      {...guest,revision:2});
    expect(await ids()).toEqual([direct.id]);
    expect(f.store.one("SELECT source_pk FROM memory_source_references WHERE event_pk=?",edited.e.id).source_pk).toBe(third.e.id);
    f.remove("owner-copy");
    expect(await ids()).toEqual([direct.id]);
    expect(f.store.one("SELECT status,content FROM memory_events WHERE id=?",edited.e.id))
      .toEqual({status:"forgotten",content:null});
    expect(f.event("late","I trust you.",at(9),{...guest,...roots("story:owner-copy")}).job_id).toBeNull();
    expect(f.store.one("SELECT status FROM memory_events WHERE id=?",base.e.id).status).toBe("processed");
    expect(f.store.one("SELECT forgotten_at FROM memory_roots WHERE root_id='shared-proof'").forgotten_at).toBeNull();
  } finally { f.store.close(); }
});

test("an ambiguous explicit event id is rejected before creating a head or consuming a revision",()=>{
  const f=companionFixture();
  try {
    f.event("letter","I feel good.",at(1),{...guest,client_id:"post"});
    f.event("letter","I feel sad.",at(1));
    expect(()=>f.event("copy","I am proud.",at(2),{...guest,...roots("letter")})).toThrow("unambiguous");
    expect(f.store.one("SELECT count(*) AS n FROM memory_heads WHERE event_id='copy'").n).toBe(0);
    const item=f.seed("copy",at(2),"I am proud.",{}, {...guest,...roots("post:letter")});
    expect(read(f).supported(item.e)).toBe(true);
  } finally {f.store.close();}
});

test("a shared root does not pass private facts, feelings, or opinions through an intermediate speaker", async () => {
  const f = companionFixture();
  try {
    f.event("residence", "This is where I used to live.", at(1), roots("sealed-letter"));
    f.event("copy", "A note in the margin.", at(2), { ...guest, ...roots("annotation","sealed-letter") });
    f.event("again", "This is a retelling.", at(3), { ...guest, ...roots("story","annotation") });
    const tainted = { ...guest, ...roots("story") };
    // Several matching results exercise the staged read as well as the
    // post-packing and companion lookups. Only the independent claim survives.
    for (let i=0; i<6; i++) {
      const place="courtyard "+i;
      f.seed("copy-"+i,at(4),"The folding chair is in "+place+".",chair(place),tainted);
    }
    f.seed("tender", at(5), "I love you.", {}, tainted);
    f.seed("opinion", at(6), "I favor leaf tea because the garden is quiet.", {
      predicate: "agent_favors", subject: "leaf tea", object: "the garden is quiet",
    }, { ...reply, ...roots("story") });
    const clean = f.seed("direct",at(7),"The folding chair is in the kitchen.",chair("kitchen"),guest);
    for (const response_format of ["full","native-v1"]) {
      const packet = await f.recall(question,at(10),{ ...elsewhere,response_format });
      expect(packet.memories.map(m=>m.id)).toEqual([clean.id]);
      expect(packet.context).toContain("kitchen");
      expect(packet.companion?.grounding.sources).toEqual([]);
      expect(JSON.stringify(packet)).not.toMatch(/courtyard|sealed-letter|annotation|tender/);
    }
    const state = await f.state("What do you think of leaf tea?",at(10),elsewhere);
    expect(state.opinions).toEqual([]);
    expect(state.grounding.sources).toEqual([]);
    const event=f.store.one("SELECT * FROM memory_events WHERE id=?",clean.e.id);
    expect(f.memory.auditPrevious(event,["agent:wren"],24)).toEqual([]);
    const context=sourceConversation(f.store,clean.e,["agent:wren"]);
    expect(f.memory.candidates(f.actor.workspace_id,["agent:wren"],question,undefined,undefined,context)
      .map(m=>m.id)).toEqual([clean.id]);
  } finally { f.store.close(); }
});

test("a late parent is required at the recorded clock even for a reply with its own root", async () => {
  const f = companionFixture();
  try {
    f.event("visitor","Hello.",at(1),guest);
    const item = f.seed("response",at(3),"The folding chair is in the workshop.",chair("workshop"),
      { ...reply,...after("story:question"),...roots("letter") });
    const earlier = await f.recall(question,at(4),elsewhere);
    expect(earlier.memories).toEqual([]);
    // Keep the two captures separated even on sub-millisecond test hosts.
    await Bun.sleep(3);
    f.event("question","Where was the chair again?",at(2),guest);
    expect((await f.recall(question,at(4),{...elsewhere,recorded_at:earlier.recorded_at})).memories).toEqual([]);
    expect((await f.recall(question,at(4),elsewhere)).memories.map(m=>m.id)).toEqual([item.id]);
    f.remove("question");
    expect((await f.recall(question,at(4),elsewhere)).memories).toEqual([]);
  } finally { f.store.close(); }
});

for (const privateParent of [true,false]) {
  test("late parent through two local replies with independently owned roots, private="+privateParent, async () => {
    const f=companionFixture();
    try {
      f.event("arrival","Hello!",at(1),guest);
      const item=f.seed("late-copy",at(5),"The folding chair is in the attic.",chair("attic"),
        { ...reply,...after("joint"),...roots("leaf") });
      f.event("joint","The second note follows.",at(4),{ ...reply,...after("bridge"),...roots("joint-record") });
      f.event("bridge","This is a copy.",at(3),{ ...reply,...after("early"),...roots("copy-record") });
      expect((await f.recall(question,at(6),elsewhere)).memories).toEqual([]);
      f.event("early","The first note.",at(2),privateParent ? home : guest);
      const expected=privateParent ? [] : [item.id];
      expect((await f.recall(question,at(6),elsewhere)).memories.map(m=>m.id)).toEqual(expected);
    } finally { f.store.close(); }
  });
}

test("a chain of early replies can inherit a late source's unowned reference", async () => {
  const f=companionFixture();
  try {
    f.event("arrival","Hello!",at(1),guest);
    f.event("first","I can check my notes.",at(3),{ ...reply,...after("earliest") });
    const last=f.seed("last",at(4),"The folding chair is in the lobby.",chair("lobby"),
      { ...reply,...after("first") });
    expect((await f.recall(question,at(5),elsewhere)).memories).toEqual([]);
    f.event("earliest","Please remind me where we put the chair.",at(2),{ ...guest,...roots("record") });
    expect((await f.recall(question,at(5),elsewhere)).memories.map(m=>m.id)).toEqual([last.id]);
    f.remove("earliest");
    expect((await f.recall(question,at(5),elsewhere)).memories).toEqual([]);
  } finally { f.store.close(); }
});

test("a matching causal name cannot mask a privately owned root", async () => {
  const f=companionFixture();
  try {
    f.event("private","A private message.",at(1),roots("later"));
    f.event("guest","Hello.",at(2),guest);
    f.seed("response",at(4),"The folding chair is in the cellar.",chair("cellar"),
      { ...reply,...after("later") });
    f.event("later","Tell me about the chair.",at(3),guest);
    expect((await f.recall(question,at(5),elsewhere)).memories).toEqual([]);
  } finally { f.store.close(); }
});

test("a second client can make a bare causal reference ambiguous but cannot override a qualified one", async () => {
  const f=companionFixture();
  try {
    f.event("parent","I moved the chair.",at(1),guest);
    const bare=f.seed("bare",at(2),"The folding chair is in the loft.",chair("loft"),
      { ...reply,...after("parent"),...roots("first") });
    const fixed=f.seed("fixed",at(3),"The folding chair is on the porch.",chair("porch"),
      { ...reply,...after("story:parent"),...roots("second") });
    const before=read(f);
    expect(before.supported(bare.e)).toBe(true);
    f.event("parent","Another chair.",at(4),{client_id:"rival"});
    f.event("story:parent","Something else.",at(4),{client_id:"rival"});
    before.reset();
    expect(before.supported(bare.e)).toBe(false);
    expect(before.supported(fixed.e)).toBe(true);
    expect((await f.recall(question,at(6),elsewhere)).memories.map(m=>m.id)).toEqual([fixed.id]);
    f.event("topic:sub","An unrelated name.",at(5),{client_id:"source"});
    f.event("sub","A similar name.",at(5),{...guest,client_id:"source:topic"});
    const joined=f.seed("ambiguous",at(5),"The folding chair is in the garage.",chair("garage"),
      { ...reply,...after("source:topic:sub"),...roots("third") });
    expect(read(f).supported(joined.e)).toBe(false);
  } finally { f.store.close(); }
});

test("a pair of cyclic replies cannot authorize each other through independently owned roots", async () => {
  const f=companionFixture();
  try {
    f.event("visitor","Hello.",at(1),guest);
    f.event("cycle-a","I am quoting the response.",at(2),
      {...reply,...roots("a"),...after("cycle-b")});
    f.seed("cycle-b",at(3),"The folding chair is in the cellar.",chair("cellar"),
      {...reply,...roots("b"),...after("cycle-a")});
    const valid=f.seed("valid",at(4),"The folding chair is on the deck.",chair("deck"),guest);
    expect((await f.recall(question,at(4),elsewhere)).memories.map(m=>m.id)).toEqual([valid.id]);
  } finally { f.store.close(); }
});

test("both the captured and resolved roots must be visible after digestion", async () => {
  const f=companionFixture();
  try {
    // The initial lookup resolves a source ID to a custom root. At digestion
    // that name also happens to be the bare ID of a different client.
    for (const capturePrivate of [true,false]) {
      const name = capturePrivate ? "parlor" : "station";
      f.event(name+"-start","I have a note.",at(1),{ ...(capturePrivate ? home : guest), ...roots(name) });
      f.event(name,"An unrelated note.",at(2),{ ...(capturePrivate ? guest : home), client_id:"two" });
      const item=f.seed(name+"-copy",at(3),"The folding chair is in the "+name+".",chair(name),
        { ...guest, ...roots("story:"+name+"-start") });
      expect(JSON.parse(item.e.roots_json)).toEqual([name]);
      expect(f.memory.support(item)[0].evidence_root_ids).toEqual(["two:"+name]);
    }
    const safe=f.seed("mine",at(4),"The folding chair is in the gazebo.",chair("gazebo"),guest);
    const packet=await f.recall(question,at(6),elsewhere);
    expect(packet.memories.map(m=>m.id)).toEqual([safe.id]);
    expect(JSON.stringify(packet)).not.toMatch(/parlor|station/);
  } finally { f.store.close(); }
});

test("alias assignment, canonicalization and history do not import private source dependencies", async () => {
  const f=companionFixture();
  try {
    f.event("private","A name I use at home.",at(1),roots("private-name"));
    f.event("local","A shared note.",at(2),{ ...guest,...roots("copy","private-name") });
    const borrowed={ ...guest,...roots("copy") };
    const alias=f.seed("alias",at(3),"Li is short for Linnea. She owns the easel.",{
      ...chair("easel"),subject:"Linnea",predicate:"owns",entity_aliases:[{canonical:"Linnea",aliases:["Li"]}],
    },borrowed);
    const local=f.seed("piano",at(4),"Li keeps a necklace in a piano.",{
      ...chair("piano"),subject:"Li",predicate:"keeps_necklace_in",
    },guest);
    const row=f.store.one("SELECT * FROM memories WHERE id=?",local.id);
    const hidden=f.store.one("SELECT * FROM memories WHERE id=?",alias.id);
    expect(row.subject).toBe("Li");
    expect(read(f).visible({...row,subject:hidden.subject,subject_id:hidden.subject_id})).toBe(false);
    // Imported historical equivalence still carries its original source.
    f.store.run("INSERT INTO memory_entity_equivalences VALUES (?,?,?,?,?,?)",f.actor.workspace_id,
      row.scope,row.subject_id,hidden.subject_id,alias.e.id,alias.e.accepted_at);
    const packet=await f.recall("Where is the necklace?",at(6),elsewhere);
    expect(packet.context).toContain("piano");
    expect(JSON.stringify(packet)).not.toContain("Linnea");
    f.seed("new",at(5),"Li moved the necklace to a stool.",{
      ...chair("stool"),subject:"Li",predicate:"keeps_necklace_in",change:{type:"state_change",target_ids:[row.id]},
    },borrowed);
    expect(read(f).visible(row)).toBe(false);
    expect((await f.recall("Where was the necklace before?",at(6),elsewhere)).memories).toEqual([]);
    f.remove("private");
    const repaired=await f.recall("Where is the necklace?",at(6),elsewhere);
    expect(repaired.memories.map(m=>m.id)).toEqual([local.id]);
    expect(repaired.context).toContain("piano");
  } finally { f.store.close(); }
});

test("a causal reference made ambiguous while packing aborts the whole reply", async () => {
  const f=companionFixture();
  try {
    f.event("parent","This is my chair.",at(1),guest);
    f.seed("reply",at(2),"The folding chair is under the table.",chair("table"),
      { ...reply,...after("parent"),...roots("reply-copy") });
    const pending=f.recall(question,at(3),elsewhere);
    f.event("parent","A different chair.",at(2),{client_id:"rival"});
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect((await f.recall(question,at(3),elsewhere)).memories).toEqual([]);
    expect(f.store.one("SELECT count(*) n FROM memory_recalls").n).toBe(1);
  } finally { f.store.close(); }
});

test("depth and breadth limits are per proof and do not hide a separately visible source", () => {
  const f=companionFixture();
  try {
    const event=(name:string,dependencies:string[])=>{
      const receipt=f.event(name,"An observation.",at(1),{...guest,...roots("root-"+name,...dependencies)});
      return f.store.one("SELECT * FROM memory_events WHERE job_id=?",receipt.job_id);
    };
    const chain=Array.from({length:26},(_,i)=>event("step"+i,i ? ["root-step"+(i-1)] : []));
    const fringe=Array.from({length:24},(_,i)=>event("fringe"+i,[]));
    const inner=Array.from({length:21},(_,i)=>event("inner"+i,fringe.map(e=>"root-"+e.event_id)));
    const fan=(n:number)=>event("fan"+n,inner.slice(0,n).map(e=>"root-"+e.event_id));
    const simple=event("single",[]);
    const check=read(f);
    expect(check.supported(chain[24])).toBe(true);
    expect(check.supported(chain[25])).toBe(false);
    expect(check.supported(fan(17))).toBe(true);
    expect(check.supported(fan(21))).toBe(false);
    expect(check.supported(simple)).toBe(true);
  } finally { f.store.close(); }
});

test("mixed root and causal links agree with independent reachability in either read order", () => {
  const speakers=[home,guest,{...guest,thread_id:"lounge"}];
  const count=64;
  const message=(i:number)=>"utterance-"+i;
  const key=(i:number)=>"opaque-"+i;
  for (let run=0; run<8; run++) {
    const f=companionFixture();
    try {
      let state=7845163+run*14321;
      const draw=(size:number)=>Math.floor((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32*size);
      const thread=Array.from({length:count},(_,i)=>i<3 ? i : draw(3));
      const links:number[][]=[];
      // The oracle uses the originally authored edges only. It never looks
      // at normalized roots, query results, or the SQLite ownership tables.
      const allowed=(i:number,viewer:number,path:number[]=[]):boolean=>
        thread[i]===viewer && !path.includes(i) && path.length<=24 &&
        links[i].every(j=>allowed(j,viewer,[...path,i]));
      for (let i=0; i<count; i++) {
        const role=i<3 ? 0 : draw(3);
        const caller=role===0 ? {} : role===1 ? assistant : {role:"inter_agent",author_id:"agent:lark"};
        const choose=(size:number)=>Array.from({length:draw(3)},()=>{
          const same=draw(4)!==0;
          const j=draw(size);
          return same && thread[j]!==thread[i] ? thread[i] : j;
        });
        const borrowed=i<3 ? [] : choose(i);
        const cited=!role ? [] : choose(count);
        links.push([...new Set([...borrowed,...cited])]);
        f.event(message(i),"I noted what we discussed.",at(1),{
          ...speakers[thread[i]],...caller,...roots(key(i),...borrowed.map(key)),
          ...after(...cited.map(j=>(draw(2) ? "story:" : "")+message(j))),
        });
      }
      const events=f.store.all("SELECT * FROM memory_events ORDER BY rowid");
      for (const [viewer,speaker] of speakers.entries()) {
        const scope=conversationRead(f.store,f.actor.workspace_id,"wren",speaker.thread_id,
          future,true,viewer!==0,viewer!==0);
        const desired=events.map((_,i)=>allowed(i,viewer));
        expect(events.map(scope.supported)).toEqual(desired);
        scope.reset();
        expect([...events].reverse().map(scope.supported)).toEqual(desired.reverse());
      }
    } finally { f.store.close(); }
  }
});
