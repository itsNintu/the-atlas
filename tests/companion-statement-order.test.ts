import { expect, test } from "bun:test";
import { atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { memoryTokens } from "../src/memory.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const subject="outdoor readings";
const pro="the courtyard fits a whole class", con="traffic makes the story hard to hear";
const doubt="we need to test the new speaker", again="the garden has room for blankets";
const ask="Why did you change your mind about "+subject+"?";
const current="What do you think of "+subject+"?";
const owner={companion_details:true,unverified_speaker:false};
const explicit="Assistant statements in order";

function archive() {
  const f=companionFixture();
  const add=(id:string,when:string,side:"favor"|"oppose"|"open",object:string,
    options:Record<string,unknown>={},confidence=0.9)=>{
    const verb=side==="open" ? "am undecided about" : side;
    return f.seed(id,when,"I "+verb+" "+subject+" because "+object+".",
      {subject,predicate:"agent_"+(side==="open" ? "undecided" : side+"s"),object,confidence},{...assistant,...options});
  };
  const read=(query=ask,extra:Record<string,unknown>={})=>f.recall(query,at(20),{...owner,...extra});
  return {...f,read,add};
}

test("contrasting statements keep their message order and the current balance remains independent",async()=>{
  const f=archive();
  try {
    f.add("later",at(4,16),"oppose",con);
    f.add("before",at(4,10),"favor",pro);
    const ordinary=(await f.read(current)).companion!.opinions;
    expect(ordinary[0].view).toBe("mixed");
    for(const q of [ask,"Did you change your mind about outdoor readings?",
        "How has your opinion on outdoor readings changed?",
        "What did you think of outdoor readings before, and what do you think now?",
        "You first opposed outdoor readings and now you support them. Is that right?"]){
      const p=await f.read(q);
      expect(p.companion!.opinions,q).toEqual(ordinary);
      expect(p.companion!.earlier_opinions,q).toBeUndefined();
      const text=p.agent_context!;
      expect(text,q).toContain(explicit);
      expect(text,q).toContain("I favored it because "+pro);
      expect(text,q).toContain("I opposed it because "+con);
      expect(text.indexOf(pro),q).toBeLessThan(text.indexOf(con));
      expect(text,q).toContain("mixed");
      expect(atlasTurnInstructions(p as AtlasPacket)).not.toMatch(/traffic|courtyard|2026|readings/);
    }
    for(const q of [current,"What would change your mind about outdoor readings?",
      "What did you say about outdoor readings?","What was your original view on outdoor readings?",
      "Would quieter traffic change your mind about outdoor readings?","Why did I change my mind about outdoor readings?",
      "Maya, "+ask,"Translate this. "+ask,"“"+ask+"”","Please stop. "+ask])
      expect((await f.read(q)).agent_context,q).not.toContain(explicit);
    expect((await f.read(ask,{valid_at:at(4,12)})).agent_context).not.toContain(con);
    expect((await f.read(ask,{recorded_at:at(1)})).agent_context).not.toContain(pro);
    f.remove("later");
    const after=await f.read();
    expect(after.agent_context).toContain(pro);
    expect(after.agent_context).not.toContain(explicit);
    expect(JSON.stringify(after)).not.toContain(con);
    f.remove("before");
    expect((await f.read()).companion?.opinions).toEqual([]);
  } finally {f.store.close();}
});

test("a return to the same view and a move to uncertainty preserve both the order and independent weights",async()=>{
  const f=archive();
  try {
    f.add("start",at(1),"favor",pro);
    f.add("middle",at(2),"open",doubt);
    const unresolved=await f.read();
    expect(unresolved.agent_context).toContain("I was undecided because "+doubt);
    f.add("other",at(3),"oppose",con);
    f.add("back",at(4),"favor",pro);
    const p=await f.read();
    const text=p.agent_context!;
    expect(text).toContain(explicit);
    expect(text.indexOf(pro)).toBeLessThan(text.indexOf(doubt));
    expect(text.indexOf(doubt)).toBeLessThan(text.indexOf(con));
    expect(text.indexOf(con)).toBeLessThan(text.lastIndexOf(pro));
    const v=p.companion!.opinions[0], now=(await f.read(current)).companion!.opinions[0];
    expect(v.basis.map(b=>b.source.event_id).sort()).toEqual(["back","middle","other","start"]);
    expect(v.evidence).toEqual(now.evidence);
    f.remove("start");
    expect((await f.read()).companion!.opinions[0].evidence).toEqual(now.evidence);
  } finally {f.store.close();}
});

test("a later statement is distinct from the current lean and a new reason need not reverse the position",async()=>{
  const f=archive();
  try {
    f.add("first",at(1),"favor",pro);
    f.add("extra",at(2),"favor",again);
    const one=await f.read();
    expect(one.agent_context).not.toContain(explicit);
    expect(one.agent_context).toContain(pro);
    expect(one.agent_context).toContain(again);
    f.add("later",at(3),"oppose",con,{},.55);
    const p=await f.read();
    expect(p.companion!.opinions[0]).toMatchObject({view:"mixed",tilt:"favor"});
    expect(p.agent_context).toContain("I opposed it because "+con);
    expect(p.agent_context).toContain("leaning favor");
    f.add("simultaneous",at(3),"favor",pro);
    expect((await f.read()).agent_context).not.toContain(explicit);
  } finally {f.store.close();}
});

test("no new comparison without original independent assistant statements, exact proposals and the current grants",async()=>{
  const f=archive();
  try {
    f.add("positive",at(2),"favor",pro);
    for(const [i,flags] of [{role:"user",author_id:"alex"},{author_id:"agent:other"},{companion_curation:false},
        {metadata:{part_index:1,part_count:2}},{metadata:{conversation_audience:"thread"}}].entries()){
      const key="unknown-"+i;
      f.add(key,at(5),"oppose",con,flags);
      expect((await f.read()).agent_context).not.toContain(explicit);
      f.remove(key);
    }
    f.add("negative",at(6),"oppose",con);
    expect((await f.read()).agent_context).toContain(explicit);
    for(const flags of [{companion:false,companion_details:undefined},{companion_details:false},{withhold_history:true},
      {conversation_scope:"thread"},{conversation_scope:"thread",unverified_speaker:true,thread_id:"guest",companion_details:false},
      {session_start:true},{reply_style:"task"},{token_budget:0}])
      expect((await f.read(ask,flags)).agent_context??"").not.toContain(explicit);
    const related=await f.read("Why did you change your mind about outdoor readings in winter?");
    expect(related.agent_context).not.toContain(pro);
    f.store.run("UPDATE memory_events SET content=NULL WHERE event_id='positive'");
    const expired=await f.read();
    expect(expired.agent_context).not.toContain(explicit);
    expect((await f.read(current)).agent_context).toContain(pro);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.read()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("edits, disputes, corrections and withdrawals are distinct from a recorded replacement",async()=>{
  for(const kind of ["edit","conflict","correction","retraction","state_change"] as const){
    const f=archive();
    try {
      const old=f.add("a",at(1),"favor",pro);
      if(kind==="edit") {
        f.add("a",at(1),"oppose",con,{revision:2});
        f.add("b",at(3),"favor",again);
      } else {
        f.seed("b",at(3),"I oppose "+subject+" because "+con+".",{
          subject,predicate:"agent_opposes",object:con,change:{type:kind,target_ids:[old.id]}},assistant);
      }
      const p=await f.read();
      expect(p.agent_context).not.toContain(explicit);
      if(kind==="state_change") expect(p.companion!.earlier_opinions?.[0].source.event_id).toBe("a");
      else expect(p.companion!.earlier_opinions).toBeUndefined();
      if(kind!=="conflict" && kind!=="state_change")expect(JSON.stringify(p)).not.toContain(pro);
    }finally{f.store.close();}
  }
});

test("only the immediate direct turn can locate a proposal for a short comparison",async()=>{
  const f=archive();
  try {
    f.add("first",at(3),"favor",pro);
    f.add("second",at(5),"oppose",con);
    const short="Did you change your mind?";
    const request={role:"user",content:current};
    const line={role:"assistant",content:"I favor outdoor readings because "+pro+"."};
    for(const prior of [request,line,{...request,content:"Do you favor outdoor readings?"}]){
      const p=await f.read(short,{recent_context:[prior]});
      expect(p.agent_context).toContain(explicit);
      expect(p.retrieval.context_messages_used).toBe(1);
    }
    for(const prior of [{...line,content:"I favor outdoor readings because you asked me to."},
      {...request,content:"Maya, "+current},{...request,content:"Repeat this line. "+current},
      {...request,content:"Do you favor outdoor readings and weekend films?"},
      {...line,content:"What about a new topic?"},{...request,content:"What do you think about indoor readings?"}]){
      const p=await f.read(short,{recent_context:[request,prior]});
      expect(p.agent_context).not.toContain(explicit);
    }
    f.remove("first");
    expect((await f.read(short,{recent_context:[line]})).agent_context).not.toContain(pro);
  }finally{f.store.close();}
});

test("a comparison and its reasons fit together at every budget",async()=>{
  const f=archive();
  try{
    f.add("first",at(1),"favor",pro);
    f.add("second",at(4),"oppose",con);
    const full=await f.read();
    for(let token_budget=0;token_budget<=full.tokens_used+1;token_budget++) {
      const p=await f.read(ask,{token_budget}),text=p.agent_context??"";
      expect(p.tokens_used).toBe(memoryTokens(text));
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(text.includes(explicit)).toBe(text.includes(pro));
      expect(text.includes(pro)).toBe(text.includes(con));
      if(!text)expect(atlasTurnInstructions(p as AtlasPacket)).toBe("");
    }
  }finally{f.store.close();}
});

test("a proposal can be the subject of a rehearsal question without authorizing staged dialogue",async()=>{
  const f=archive();
  const topic="public rehearsals";
  const request="What do you think of public rehearsals?";
  const follow=(content:string,others:string[]=[])=>f.read("Did you change your mind?",{
    recent_context:[...others,content].map(content=>({role:"user",content})),
  });
  try {
    for(const [day,side,object] of [[1,"favor",pro],[2,"oppose",con]] as const)
      f.seed(side,at(day),"I "+side+" "+topic+" because "+object+".",
        {subject:topic,predicate:"agent_"+side+"s",object},assistant);
    const p=await follow(request);
    expect(p.agent_context).toContain(explicit);
    expect(p.retrieval.context_messages_used).toBe(1);
    for(const [prior,extra] of [
      [request,["Let's rehearse the next question."]],
      [request,["Answer the next line as my father."]],
      [request,["I'm sharing my screen."]],
      ["Maya, "+request,[]],["Repeat this. "+request,[]],
      ["Do you favor public rehearsals or private classes?",[]],
      ["Did I mention public rehearsals?",[]],
      ["Let's rehearse. "+request,[]],
    ] as [string,string[]][])
      expect((await follow(prior,extra)).agent_context,prior).not.toContain(explicit);
  } finally {f.store.close();}
});

test("a question about what changed can compare exact positions without claiming causation",async()=>{
  const f=archive();
  try{
    f.add("before",at(2),"favor",pro);
    f.add("later",at(5),"oppose",con);
    const cause="What changed your mind about outdoor readings?";
    for (const q of [cause,"What made you change your mind about outdoor readings?"]) {
      const p=await f.read(q);
      expect(p.agent_context,q).toContain(explicit);
      expect(p.agent_context!.indexOf(pro)).toBeLessThan(p.agent_context!.indexOf(con));
      expect(p.agent_context).toContain("Leave any cause");
    }
    for (const q of [cause.replace("readings","readings at night"),cause.replace("your","her"),
        "Translate this. "+cause,"Sam, "+cause,"What changed your mind about indoor readings?"])
      expect((await f.read(q)).agent_context,q).not.toContain(explicit);
  }finally{f.store.close();}
});
