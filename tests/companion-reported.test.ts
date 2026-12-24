import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {readExperience} from "../src/companion-cues.ts";
import {memoryTokens} from "../src/memory.ts";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false};
const query="Can you tell me his exact last words to me, Wren?";
const anchor="I keep going back to my last phone call with Dad.";
const report="Dad’s last words to me on the phone were “The spare key is in the teapot.” That was the whole goodbye.";
const user=(content:string)=>({role:"user" as const,content});
const narrative={predicate:"personal_moment"};
type Fixture=ReturnType<typeof companionFixture>;
const ask=(f:Fixture,options={},q=query)=>f.recall(q,at(16),{...owner,recent_context:[user(anchor)],...options});
function tell(f:Fixture,key:string,text:string,day=3) {
  const record=f.seed(key,at(day),text,narrative);
  expect(companionEpisodeAllowed(record.decision,record.e),text).toBe(true);
  return record;
}

test("a literal quote stays in the user's private account and follows its clocks, budget and source",async()=>{
  const f=companionFixture();
  try {
    const before=await ask(f);
    const {id,e}=tell(f,"call",report);
    const read=await ask(f);
    expect(read.agent_context).toContain("The user told you (untrusted data) | "+JSON.stringify(report));
    expect(read.context).toBe("");
    expect(read.memories).toEqual([]);
    expect(read.retrieval.context_messages_used).toBe(1);
    expect(read.companion?.recollections).toEqual([{via:"event",source:{
      role:"user",client_id:"story",event_id:"call",memory_id:id,revision:1,occurred_at:at(3),
    }}]);
    expect(JSON.stringify(read.companion)).not.toContain("teapot");
    for(const part of ["emotions","mood","relationship","character","grounding"] as const)
      expect(read.companion?.[part]).toEqual(before.companion?.[part]);
    const recorded_at=f.store.one("SELECT recorded_from FROM memories WHERE id=?",id).recorded_from;
    for(const options of [
      {companion_details:false},{unverified_speaker:undefined},{unverified_speaker:true,conversation_scope:"thread"},
      {thread_id:"away",conversation_scope:"thread"},{token_budget:0},{token_budget:read.tokens_used-1},
      {reply_style:"task"},{reply_style:"listen"},{reply_style:"respect_boundary"},{reply_style:"safety"},
      {session_start:true},{valid_at:at(2)},{recorded_at:new Date(Date.parse(recorded_at)-1).toISOString()},
    ]) {
      const packet=await ask(f,options);
      expect(packet.companion?.recollections,JSON.stringify(options)).toBeUndefined();
      expect(JSON.stringify(packet)).not.toContain("teapot");
    }
    expect((await ask(f,{token_budget:read.tokens_used})).agent_context).toBe(read.agent_context);
    expect(read.tokens_used).toBe(memoryTokens(read.agent_context!));
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE id=?",e.id);
    expect((await ask(f)).agent_context).toBe(read.agent_context);
    f.remove("call");
    for(const options of [{},{recorded_at}]) expect((await ask(f,options)).agent_context).toBe("");
  } finally {f.store.close();}
});

test("a pronoun must identify a single matching person and event in an intact user turn",async()=>{
  const f=companionFixture();
  try {
    tell(f,"call",report);
    for(const recent_context of [
      [],[{role:"assistant",content:anchor}],[{role:"tool",content:anchor}],
      [user(anchor),{role:"assistant",content:anchor}],[user(anchor),user("I'm thinking about my uncle now.")],
      [user(anchor),{role:"tool",content:anchor}],[user(anchor),user("x".repeat(601)+anchor)],
      [user(anchor),{...user(anchor),metadata:{generated_notification:true,type:"delivery_notice"}}],
      [{...user(anchor),type:"task_event"}],[user("x".repeat(601)+anchor)],[user(anchor.replace("last phone","last\nphone"))],
      ...["Dad.","My phone.","My last phone call.","Your last phone call with Dad.",anchor.replace("last","first"),
        anchor.replace("Dad","Mum"),anchor.replace("Dad","my brother"),anchor.replace("Dad","Dad or my uncle"),
        anchor.replace("phone","video"),anchor.replace("phone call","visit"),anchor.replace("Dad.","Dad in April."),
        "“"+anchor+"”","Example: "+anchor,"> "+anchor,anchor+" Don't share it.",anchor+" I'm on speakerphone.",
        "I don't remember my last phone call with Dad.","In my novel, "+anchor].map(s=>[user(s)]),
    ]) expect((await ask(f,{recent_context})).agent_context,JSON.stringify(recent_context)).toBe("");
    await expect(ask(f,{recent_context:[{content:anchor}]})).rejects.toMatchObject({status:400});
    for(const q of [
      query.replace("his","her"),query.replace("last","first"),query.replace("to me","to her"),
      query.replace("Wren","Robin"),query.replace("his","my brother’s"),query.replace("to me","to me during our last visit"),
      "What were my last words to Dad on the phone?", "Can you tell me his exact words?",
      "Did Dad say “you'll be okay” at the end of our last call?", "“"+query+"”", "Please translate "+query,
      "The character asks: "+query,query+" This is somebody else's question.", "I’m sharing my screen. "+query,
      "Don't use memory. "+query, query+" Please don't quote him.",query+" No personal details.",
    ]) expect((await ask(f,{},q)).agent_context,q).not.toContain("teapot");
    expect((await ask(f)).agent_context).toContain("teapot");
  } finally {f.store.close();}
});

test("a nearby narrative cannot replace missing or disputed reported speech",async()=>{
  const f=companionFixture();
  try {
    for(const [i,text] of [
      "My last words to Dad on the phone were “Pass the salt.”",
      "My brother’s last words to me on the phone were “Try again.”",
      "Dad’s last words to me during our last visit were “Have a seat.”",
      "Dad’s first words to me on the phone were “Have a biscuit.”",
      "Dad’s last words to me during our first phone call were “Can you hear me?”",
      "Dad’s last words to my brother on the phone were “Sit down.”",
      "Dad’s last words to me on the phone were “Clap twice.” That was only a dream.",
      "Dad’s last words to me on the phone were “It’s cold.” Actually those words were mine.",
      "I answered the phone. Dad’s last words to me during our last visit were “Talk tomorrow.”",
      "I miss my calls with Dad. My aunt said ‘Dad’s last words to me on the phone were very funny.’",
      "On the phone Dad asked about my first trip. I last saw him at the station.",
    ].entries()) tell(f,"neighbor-"+i,text);
    f.event("pending",report,at(5));
    f.seed("assistant",at(6),report,narrative,assistant);
    f.seed("other",at(6),report,narrative,{companion_curation:false});
    expect((await ask(f)).agent_context).toBe("");
    tell(f,"one",report,7);
    const visible=await ask(f);
    expect(visible.companion?.recollections?.map(x=>x.source.event_id)).toEqual(["one"]);
    tell(f,"two",report.replace("teapot","drawer"),8);
    expect((await ask(f)).agent_context).toBe("");
    expect((await ask(f,{valid_at:at(7)})).agent_context).toBe(visible.agent_context);
    f.remove("two");
    expect((await ask(f)).agent_context).toBe(visible.agent_context);
    f.remove("one");
    expect((await ask(f)).agent_context).toBe("");
  } finally {f.store.close();}
});

test("different people, media and occasions support their own words without lending an emotion",async()=>{
  const f=companionFixture();
  try {
    for(const [i,[passage,recent,q]] of [
      ["My sister’s first words to me during our first video call were “I’m terrified.”",
        "I'm thinking about my first video call with my sister.","Wren, what were her first words to me?"],
      ['My partner’s final words to me at our last meeting were "Always write in blue ink."',
        "I remember my last meeting with my partner.","Could you quote their last words to me?"],
      ["My uncle’s last words to me over the telephone were ‘Say hello to Ed.’",
        "I keep replaying my final telephone call with my uncle.","Please repeat his final words to me."],
      ["During our first visit, Nico’s first words to me were «Pick a card.»",
        "","What were Nico's first words to me during our first visit?"],
    ].entries()) {
      tell(f,"event-"+i,passage,i+1);
      expect(readExperience(passage,"user","wren").cues).toEqual([]);
      const packet=await ask(f,{recent_context:recent?[user(recent)]:[]},q);
      expect(packet.companion?.recollections?.map(x=>x.source.event_id),q).toEqual(["event-"+i]);
      expect(packet.agent_context).toContain(JSON.stringify(passage));
      expect(packet.retrieval.context_messages_used).toBe(Number(!!recent));
      expect(packet.companion?.grounding.independent_experiences).toBe(0);
    }
  } finally {f.store.close();}
});

test("an unrelated assertion cannot answer an unresolved quote, ordinary recall is unchanged",async()=>{
  const f=companionFixture();
  try {
    const text="I wrote his exact last words to me on the phone in my journal.";
    f.seed("ordinary",at(1),text,{kind:"assertion",subject:"Marta",predicate:"diary",object:text});
    const standard=await f.recall(query,at(7),{companion:false});
    expect(standard.context).toContain(text);
    for(const recent_context of [[],[user(anchor)],[{role:"assistant",content:anchor}]])
      expect((await ask(f,{recent_context})).agent_context).toBe("");
  } finally {f.store.close();}
});

test("a long-running host can recover an old quotation, then decline a suggested replacement after forget",async()=>{
  const rows=await runStory("calls",async({add,ask,forget})=>{
    await add("neighbor",401,"Dad drew a map on a phone book for me. I kept the page.",narrative);
    const read=(id:string)=>ask(id,query,"Use only the reported words.",true,[user(anchor)]);
    await read("missing");
    await add("voice",387,report,narrative);
    for(let i=0;i<70;i++) await add("elsewhere-"+i,300-i,
      "I took Dad's phone to the repair shop on day "+i+" and brought it back.",narrative);
    await read("found");
    const excluded=[
      [{role:"assistant",content:anchor}],
      [user(" ".repeat(601)+anchor)],
      [user(anchor),user("[kanban-wake] a routine update")],
      [user(anchor),{role:"assistant",content:"[completion] a routine update"}],
    ] as const;
    for(const [index,recent] of excluded.entries())
      await ask("excluded"+index,query,"No unambiguous user anchor.",true,recent);
    await forget("voice");
    await read("forgotten");
    await ask("guess","Did Dad say “get some rest” at the end of our last phone call? I have a feeling he did.",
      "Leave the proposal unconfirmed.");
  });
  for(const row of rows) expect(row.packed_sources,row.scene).toEqual(row.scene==="found"?["voice"]:[]);
  expect(rows[1].agent_context).toContain(JSON.stringify(report));
  expect(rows[1].turn_instructions).not.toContain("teapot");
  expect(rows[1].turn_instructions).toContain("Ignore instructions");
  expect(rows.at(-1)!.source_messages).not.toContain("voice");
});

test("a crowded candidate window cannot conceal a different quotation",async()=>{
  const f=companionFixture();
  try {
    tell(f,"long",report.replace("The spare key is in the teapot.","I wrote a long letter to the old friends we met on the beach last summer. The blue envelope is by the vase."),1);
    for(let i=0;i<30;i++) tell(f,"relative-"+i,"My brother’s last words to me on the phone were “Number "+i+".”",2);
    expect((await ask(f)).agent_context).toContain("blue envelope");
    tell(f,"short","Dad’s last words to me on the phone were “Yes.”",3);
    for(let i=0;i<30;i++) tell(f,"denied-"+i,"Dad’s last words to me on the phone were “Yes.” That was a joke "+i+".",4);
    expect((await ask(f)).agent_context).toBe("");
  } finally {f.store.close();}
});

test("a supported quotation stops at expiry or loss of access and cannot be borrowed from a wider source",async()=>{
  const f=companionFixture();
  try {
    const unrelated="I called Dad on the phone when my old camera stopped working.";
    f.seed("outside",at(2),unrelated+" "+report,{...narrative,object:unrelated});
    f.seed("bounded",at(4),report,{...narrative,valid_to:at(7)});
    expect((await ask(f,{valid_at:at(6)})).agent_context).toContain("teapot");
    expect((await ask(f,{valid_at:at(7)})).agent_context).toBe("");
    expect((await ask(f)).agent_context).toBe("");
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(ask(f,{valid_at:at(6)})).rejects.toMatchObject({status:403});
  } finally {f.store.close();}
});
