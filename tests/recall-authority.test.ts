import {test,expect} from "bun:test";
import {lab,at,first,question,tea,script} from "./connect-lab.ts";
import {join} from "node:path";
import {PROTOCOL} from "../plugins/atlas-memory/scripts/wire.ts";

async function sample(){
  const f=await lab();
  const a=await f.bind("hermes"),b=await f.bind("paradev");
  let n=0;
  const send=async (text:string,d:any,mode:"owner"|"agent"="owner")=>{
    f.decisions.set(text,d);
    const client=mode==="owner"?a.client:b.client;
    const s={session:"u",source:"m"+ ++n,occurred_at:new Date(Date.parse(at)+n*86400000).toISOString(),text};
    expect(client.capture(mode==="owner"?{...s,producer:"owner_input",visibility:"shared"}:{...s,producer:"assistant_reply"})).toBe("captured");
    expect(await client.box.flush()).toBe(1);await f.drain();
  };
  const ask=async(query:string,extra={})=>{
    const r=await f.call("POST","/v1/recall",{query,thread_id:"q",agent_id:b.c.agent_id,...extra},b.c.token);
    expect(r.status).toBe(200);
    return r.body.data;
  };
  return {f,a,b,send,ask};
}

test("current owner evidence outranks a more confident private guess and repeated identical assertions stay concise",async()=>{
  const {f,send,ask}=await sample();
  try{
    await send(first,tea);
    await send("My breakfast tea preference is still bergamot.",tea);
    await send("I suspect the breakfast tea preference is lapsang.",{
      ...tea,scope:"agent:paradev",kind:"hypothesis",object:"lapsang breakfast tea",importance:1,confidence:.999},"agent");
    expect(f.store.one("SELECT COUNT(*) n FROM memories").n).toBe(3);
    const current=await ask(question);
    expect(current.memories.map((m:any)=>m.object)).toEqual([tea.object]);
    expect(current.context).not.toContain("lapsang");
    expect(current.memories[0].supports[0].role).toBe("user");
    const guesses=await ask("What was the agent's hypothesis about breakfast tea?");
    expect(guesses.memories.map((m:any)=>m.object)).toEqual(["lapsang breakfast tea"]);
    expect(guesses.context).toContain("lapsang");
    expect(guesses.context.toLowerCase()).toContain("tentative");
    expect(guesses.context).toContain("agent:paradev");
    expect((await ask("What was the agent's hypothesis about dinner tea?")).memories).toEqual([]);
  }finally{f.close()}
});
test("an owner statement about a coworker is distinct from the owner's own preference",async()=>{
  const {f,send,ask}=await sample();
  try{
    const other="Bela prefers toasted rice tea for breakfast.";
    await send(other,{...tea,subject:"Bela",object:"toasted rice tea for breakfast"});
    expect((await ask(question)).context).toBe("");
    await send(first,tea);
    expect((await ask(question)).memories.map((m:any)=>m.subject)).toEqual(["Alex"]);
    expect((await ask("What tea does Bela prefer for breakfast?")).memories.map((m:any)=>m.subject)).toEqual(["Bela"]);
    expect((await ask("What tea does Kenji prefer for breakfast?")).context).toBe("");
  }finally{f.close()}
});

test("current answers, explicit change questions, scoped thread follow-ups and valid time are distinct",async()=>{
  const {f,send,ask}=await sample();
  try{
    await send(first,tea);
    const id=f.store.one("SELECT id FROM memories").id;
    await ask(question);
    const next="mint tea for breakfast";
    await send("I switched my breakfast tea to mint in March.",
      {...tea,object:next,kind:"update",valid_from:"2026-03-01T00:00:00Z",change:{type:"state_change",target_ids:[id]}});
    const follow=await ask("What changed?");
    expect(follow.context).toContain("mint tea");
    expect(follow.context).toContain("HISTORICAL");
    expect((await ask("What changed?",{thread_id:"empty"})).memories).toHaveLength(0);
    expect((await ask(question)).memories.map((m:any)=>m.object)).toEqual([next]);
    const changes=await ask("How has my breakfast tea preference changed?");
    expect(changes.context).toContain("HISTORICAL");
    expect(changes.context).toContain("bergamot");
    expect(changes.context).toContain("mint tea");
    expect((await ask(question,{valid_at:"2026-02-10T00:00:00Z"})).memories.map((m:any)=>m.object)).toEqual([tea.object]);
  }finally{f.close()}
});
test("a confirmed explicit time slice remains labelled after a handover, never after withdrawal",async()=>{
  const {f,a,b,send,ask}=await sample();
  try{
    await send(first,tea);
    const {id,valid_from,recorded_from}=f.store.one("SELECT * FROM memories");
    const change="2026-03-01T00:00:00.000Z",when="2026-02-15T12:00:00.000Z";
    await send("I switched my breakfast tea to mint in March.",{...tea,object:"mint tea",kind:"update",
      valid_from:change,change:{type:"state_change",target_ids:[id]}});
    const wire={protocol:PROTOCOL,client_id:"paradev",agent_id:"paradev",thread_id:"q"};
    const past=await ask(question,{...wire,valid_at:when,response_format:"native-v1",delivery_format:"evidence-v1"});
    expect(past.memories[0]).toMatchObject({id,valid_to:change});
    const confirm=()=>f.call("POST","/v1/memory/confirm",{...wire,recall_id:past.recall_id},b.c.token);
    expect((await confirm()).body.data.current).toBe(true);
    const read=async(opts:object)=>{
      const r=await b.run([process.execPath,join(script,"connect.ts"),"stdio",b.file,b.state,"paradev"],
        {protocol:PROTOCOL,action:"recall",session:"h",turn:crypto.randomUUID(),query:question,...opts});
      return JSON.parse(r.out);
    };
    const row=(p:any)=>JSON.parse(p.context.split("\n")[2])[0];
    const then=await read({valid_at:when});
    expect(then.state).toBe("ready");
    expect(row(then)).toMatchObject({id,valid_from,recorded_from,valid_to:change,as_of:{valid_at:when}});
    const known=await read({valid_at:"2026-04-15T12:00:00Z",recorded_at:recorded_from});
    expect(row(known)).toMatchObject({id,recorded_from,as_of:{recorded_at:recorded_from}});
    const current=row(await read({}));
    expect(current.fact).toContain("mint tea");
    expect(current.valid_from).toBe(change);
    expect(current.as_of).toBeUndefined();
    expect((await read({valid_at:"2026-02-31T12:00:00Z"})).error).toBe("bad_input");
    expect((await read({recorded_at:123})).error).toBe("bad_input");
    expect(a.client.capture({session:"u",source:"m1",producer:"owner_input",occurred_at:valid_from,
      revision:2,operation:"delete",text:""})).toBe("captured");
    expect(await a.client.box.flush()).toBe(1);
    expect((await confirm()).body.data.current).toBe(false);
    expect((await read({valid_at:when})).context).toBe("");
  }finally{f.close()}
});

test("an explicitly single-turn instruction cannot become a standing preference, mixed speech and discussion survive",async()=>{
  const {f,send,ask}=await sample();
  try {
    const preference={subject:"Alex",predicate:"answer_format",object:"prefers terse bullet lists"};
    const ephemeral="Only for this reply, please use terse bullet lists.";
    await send(ephemeral,preference);
    expect((await ask("terse bullet lists")).context).toBe("");
    expect(f.store.one("SELECT content FROM memory_events").content).toBe(ephemeral);
    await send("For this session, skip the warm-up. I always prefer detailed slide notes.",
      {...preference,object:"prefers detailed slide notes"});
    expect((await ask("detailed slide notes")).context).toContain("detailed slide notes");
    await send('I wrote "for this turn only" in the troubleshooting manual.',{subject:"Manual",predicate:"documents",object:"temporary instructions"});
    expect((await ask("manual temporary instructions")).context).toContain("temporary instructions");
  }finally{f.close()}
});
test("an unanchored change question abstains even with an accidental semantic match",async()=>{
  const {f,send,ask}=await sample();
  try{
    f.synthetic.embed=async()=>({model:"constant",vectors:[[1,0]]});
    await send(first,tea);
    expect((await ask("What changed?")).context).toBe("");
    await ask(question);
    expect((await ask("What changed?")).context).toBe("");
  }finally{f.close()}
});
test("short questions about provenance, former and current state stay on the last supported subject in this thread",async()=>{
  const {f,send,ask}=await sample();
  try{
    await send(first,tea);
    await send("We make porcelain buttons.",{subject:"Workshop",predicate:"makes",object:"porcelain buttons"});
    const id=f.store.one("SELECT id FROM memories WHERE predicate=?",tea.predicate).id;
    await ask(question);
    const source=await ask("How do you know?");
    expect(source.memories.map((m:any)=>m.id)).toEqual([id]);
    expect(source.memories[0].supports[0]).toMatchObject({role:"user",client_id:"hermes",author_id:"alex"});
    await send("Since March, mint is my breakfast tea.",{...tea,kind:"update",object:"mint tea",
      valid_from:"2026-03-01T00:00:00Z",change:{type:"state_change",target_ids:[id]}});
    f.restart();
    const changes=await ask("What changed?");
    expect(changes.memories).toHaveLength(2);
    const prior=await ask("What was true then?");
    expect(prior.memories.map((m:any)=>m.object)).toEqual([tea.object]);
    expect(prior.memories[0].historical).toBe(true);
    expect(prior.context).toContain("HISTORICAL");
    const current=await ask("What’s current?");
    expect(current.memories.map((m:any)=>m.object)).toEqual(["mint tea"]);
    expect((await ask("What's your source for that?")).memories.map((m:any)=>m.object)).toEqual(["mint tea"]);
    expect((await ask("Unrelated question about zeppelins?")).context).toBe("");
    expect((await ask("How do you know that?")).context).toBe("");
  }finally{f.close()}
});

test("no bare follow-up can bootstrap a topic from a semantic collision, another tab, a correction or a withdrawn scope",async()=>{
  const {f,b,send,ask}=await sample();
  try{
    f.synthetic.embed=async()=>({model:"test-semantic-collision",vectors:[[1,0]]});
    await send(first,tea);
    const id=f.store.one("SELECT id FROM memories").id;
    await ask(question);
    for(const query of ["How do you know?","What changed?","What's current?","What was true then?"])
      expect((await ask(query,{thread_id:"different"})).context).toBe("");
    await send("I meant mint, not bergamot.",{...tea,kind:"update",object:"mint tea",
      change:{type:"correction",target_ids:[id]}});
    expect((await ask("What was true then?")).context).toBe("");
    await ask(question);
    expect((await f.call("POST","/v1/memory/grants",{principal_id:b.binding.principal_id,scope:"user:alex",actions:[]})).status).toBe(200);
    expect((await ask("How do you know that?")).context).toBe("");
  }finally{f.close()}
});
test("an owner speaking about another person's display label never aliases the speaker to the subject",async()=>{
  const {canonicalOwnerDecision}=await import("../src/memory-attribution.ts");
  const relation={kind:"assertion" as const,subject:"Teammate",predicate:"works_with",object:"Alex987654321",object_entity:true};
  const event={role:"user",author_id:"alex"};
  const d:any=canonicalOwnerDecision(relation,event);
  expect(d.subject).toBe("Teammate");
  expect(d.entity_aliases.flatMap((x:any)=>x.aliases)).not.toContain("Teammate");
  expect(d.entity_aliases.flatMap((x:any)=>x.aliases)).toContain("Alex987654321");
});
