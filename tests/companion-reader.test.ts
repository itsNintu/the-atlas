import {App} from "../src/app.ts";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {Review,type ReadRequest,type Reader} from "../src/companion-reader.ts";

const blue="I left the blue mug on the kitchen table because I wanted to remember to wash it.";
const yellow="I left the yellow mug on the kitchen table because I wanted to use it in the morning.";
const dawn="opening the garden at dawn", dusk="opening the garden at dusk";
const why="Why did I leave the blue mug on the table?";
const which="Which mug did I leave on the kitchen table?";
const proposal="Should we open the garden for sunrise?";
const owner={unverified_speaker:false,companion_details:true,valid_at:undefined};

// Only the score callback is a test double. Event intake, explicit decisions,
// permission checks, selection, reprojection and token packing run in memory.
function scene() {
  const f=companionFixture();
  for (const [i,text] of [blue,yellow].entries()) {
    const {decision,e}=f.seed(i?"yellow":"blue",at(i+1),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
  }
  for (const [id,subject,object] of [
    ["gate","garden gates","they protect young seedlings"],
    ["dawn",dawn,"quiet paths help people explore"],
    ["dusk",dusk,"the benches are cooler after sunset"],
  ]) {
    const {decision,e}=f.seed(id,at(5),"I favor "+subject+" because "+object+".",
      {subject,object,predicate:"agent_favors"},assistant);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
  }
  const ask=(q:string,opts:Record<string,unknown>={})=>f.recall(q,at(12),{...owner,...opts});
  const calls:ReadRequest[]=[];
  const install=(score:Reader["score"],enabled:Reader["enabled"]=()=>true)=>{
    calls.length=0;
    f.memory.reader={enabled,async score(request,canSend) {
      calls.push(request);
      return score(request,canSend);
    }};
  };
  return {...f,ask,install,calls};
}
const choose:Reader["score"]=async r=>r.texts.map(s=>s===dawn||s===blue?20:-20);

test("one comparison can locate a cited account or an assistant topic within its own evidence",async()=>{
  const f=scene();
  try {
    expect((await f.ask(which)).agent_context).toBe("");
    expect((await f.ask(proposal)).agent_context).toBe("");
    f.install(choose);
    const account=await f.ask(which);
    expect(account.retrieval.reader_status).toBe("scored");
    expect(account.retrieval.reader_ms).toBeGreaterThanOrEqual(0);
    expect(f.calls).toEqual([{kind:"account",query:which,texts:[yellow,blue]}]);
    expect(account.companion?.recollections).toMatchObject([{source:{event_id:"blue",role:"user"}}]);
    expect(account.companion?.opinions).toEqual([]);
    expect(account.agent_context).toContain(blue);
    expect(account.agent_context).not.toContain(yellow);
    const opinion=await f.ask(proposal);
    expect(f.calls.slice(1)).toEqual([{kind:"topics",query:proposal,texts:["garden gates",dawn,dusk]}]);
    expect(opinion.companion?.opinions).toMatchObject([{topic:dawn,view:"favor",related:true,
      basis:[{reason:"quiet paths help people explore",source:{event_id:"dawn",role:"assistant"}}]}]);
    expect(opinion.companion?.recollections).toBeUndefined();
    expect(opinion.agent_context).not.toMatch(/kitchen|cooler after sunset|seedlings/);
    for (const p of [account,opinion]) {
      expect(p.memories).toEqual([]);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    }
    // Suppressing a weak match changes only this read.
    f.install(async()=>[-20]);
    const veto=await f.ask(why);
    expect(f.calls).toEqual([{kind:"account",query:why,texts:[blue]}]);
    expect(veto.companion?.recollections).toBeUndefined();
    f.memory.reader=undefined;
    expect((await f.ask(why)).agent_context).toContain(blue);
    expect((await f.ask(which)).agent_context).toBe("");
    expect((await f.ask(proposal)).agent_context).toBe("");
  } finally {f.store.close();}
});

test("unavailable or invalid comparisons preserve ordinary recall and cannot invite a new opinion",async()=>{
  const f=scene();
  try {
    const variants:Reader["score"][]=[
      async()=>undefined, async()=>{throw Error("unavailable")}, async()=>[],
      async r=>r.texts.map(()=>Number.NaN), async r=>r.texts.map(()=>201),
      async r=>new Array<number>(r.texts.length),
    ];
    const output=async(q:string)=>{
      const p=await f.ask(q);
      return [p.agent_context,p.context,p.tokens_used,p.companion?.opinions.map(o=>o.topic),
        p.companion?.recollections?.map(r=>r.source.event_id),p.companion?.response.posture];
    };
    for (const q of [which,why,proposal,"Would you choose dawn for the garden's opening time?"]) {
      f.memory.reader=undefined;
      const baseline=await output(q);
      for (const score of variants) {
        f.install(score);
        expect(await output(q),q).toEqual(baseline);
        expect(f.calls.length).toBe(1);
      }
    }
    f.install(async()=>undefined);
    expect((await f.ask(why)).retrieval.reader_status).toBe("unavailable");
    for(const q of ["Would you let me know when the garden gates arrive?",
        "Should we meet at the garden gates?","Would you visit the garden gates?"]) {
      f.memory.reader=undefined;
      const baseline=await output(q);
      expect(baseline[0]).toBe("");
      f.install(choose);
      expect(await output(q),q).toEqual(baseline);
      expect(f.calls).toEqual([]);
    }
    for(const q of [which,proposal]) for (const gap of [0,1]) {
      f.install(async r=>r.texts.map((_,i)=>i ? 20-gap : 20));
      expect((await f.ask(q)).agent_context).toBe("");
      expect(f.calls).toHaveLength(1);
      expect(f.calls[0].texts.length).toBeGreaterThan(1);
    }
  } finally {f.store.close();}
});

test("reader consent, audience, current evidence and query restrictions apply before scoring",async()=>{
  const f=scene();
  try {
    const blocked:Record<string,unknown>[]=[
      {token_budget:0},{token_budget:127},{companion_details:false},
      {companion:false,companion_details:false},{unverified_speaker:undefined},
      {conversation_scope:"thread"},{unverified_speaker:true,conversation_scope:"thread"},
      {session_start:true},{valid_at:at(15)},{recorded_at:at(15)},{reply_style:"task"},
      {recent_context:[{role:"user",content:"I'm sharing my screen."}]},
    ];
    for(const q of [which,proposal]) {
      f.install(choose,(workspace,agent)=>workspace!==f.actor.workspace_id || agent!=="wren");
      expect((await f.ask(q)).agent_context).toBe("");
      expect(f.calls).toEqual([]);
      f.install(choose);
      for (const options of blocked) {
        await f.ask(q,options);
        expect(f.calls,JSON.stringify(options)).toEqual([]);
      }
      const veto=await f.ask(q,{withhold_history:true});
      expect(veto.retrieval.history_withheld).toBe(true);
      expect(veto.retrieval.reader_status).toBeUndefined();
      expect(veto.agent_context??"").not.toMatch(/kitchen|garden|seedlings/);
      expect(f.calls).toEqual([]);
      await f.ask(q);
      expect(f.calls).toHaveLength(1);
    }
    f.remove("blue");
    f.remove("dawn");
    f.install(choose);
    await f.ask(which);
    await f.ask(proposal);
    expect(f.calls.map(r=>r.texts)).toEqual([[yellow],["garden gates",dusk]]);
  } finally {f.store.close();}
});

test("a score is discarded after a deletion, a guest arrival or revoked reader consent",async()=>{
  for (const change of ["erase account","erase view","guest","disable"] as const) {
    const f=scene();
    try {
      const seen:boolean[]=[];
      let enabled=true;
      f.install(async(r,canSend)=>{
        seen.push(canSend());
        await Promise.resolve();
        if (change==="erase account") f.remove("blue");
        if (change==="erase view") f.remove("dawn");
        if (change==="guest") f.event("visit","Hello",at(12),{author_id:"mcp:user:unknown"});
        if (change==="disable") enabled=false;
        seen.push(canSend());
        return choose(r,canSend);
      },()=>enabled);
      const query=change==="erase account"||change==="guest" ? which : proposal;
      await expect(f.ask(query)).rejects.toMatchObject({status:409,code:"memory_context_changed"});
      expect(seen).toEqual([true,false]);
      expect(f.calls).toHaveLength(1);
    } finally {f.store.close();}
  }
});

test("a decision is local to an ordered choice set and an unchanged review mode",async()=>{
  const reader:Reader={enabled:()=>true,score:choose};
  for (const change of ["different","reordered","mode","empty","oversize","unusable"]) {
    const review=new Review(which,reader);
    expect(review.account([yellow,blue],false)).toBeUndefined();
    expect(await review.score(()=>true)).toBe(true);
    expect(review.account([yellow,blue],false)).toBe(1);
    const texts=change==="empty" ? [] : change==="oversize" ? [blue,yellow,blue,yellow] : change==="unusable" ? [""]
      : change==="different" ? [blue] : change==="reordered" ? [blue,yellow] : [yellow,blue];
    expect(review.account(texts,change==="mode")).toBeUndefined();
    expect(review.ambiguous).toBe(true);
    expect(review.account([yellow,blue],false)).toBeUndefined();
  }
  const review=new Review(proposal,reader);
  expect(review.topics([dusk,dawn])).toBeUndefined();
  expect(await review.score(()=>true)).toBe(true);
  expect(review.topics([dusk,dawn])).toEqual([dawn]);
  expect(review.topics([dawn,dusk])).toBeUndefined();
  expect(review.ambiguous).toBe(true);
});

test("pre-consent, low-confidence, borrowed, partial and quoted evidence cannot become reader options",async()=>{
  for (const mode of ["control","pre-consent","weak","borrowed","multipart","quoted","excerpt"]) {
    const f=companionFixture();
    try {
      f.seed("cat",at(1),"I adopted my cat on a Thursday.",{predicate:"personal_moment"});
      // Deliberately insert some inadmissible decisions to exercise read-time
      // checks against old or partial data, with a full-evidence control.
      const claim=mode==="weak" ? {confidence:.25} : {};
      const source=mode==="pre-consent" ? {companion_curation:false}
        : mode==="multipart" ? {metadata:{part_count:2}} : {};
      const text=(s:string)=>mode==="quoted" ? "I wrote this in my novel. “"+s+"”"
        : mode==="excerpt" ? s+" I had a long day." : s;
      const reason="quiet paths help people explore";
      f.seed("blue",at(2),text(blue),{predicate:"personal_moment",object:blue,...claim},
        {...source,...(mode==="borrowed"?{evidence_root_ids:["story:cat"]}:{})});
      f.seed("dawn",at(3),text("I favor "+dawn+" because "+reason+"."),
        {predicate:"agent_favors",subject:dawn,object:reason,...claim},
        {...assistant,...source,...(mode==="borrowed"?{causal_parent_ids:["story:cat"]}:{})});
      const sent:ReadRequest[]=[];
      f.memory.reader={enabled:()=>true,async score(r){sent.push(r);return [20];}};
      for (const query of [why,proposal]) await f.recall(query,at(12),owner);
      const account:ReadRequest={kind:"account",query:why,texts:[blue]};
      const topic:ReadRequest={kind:"topics",query:proposal,texts:[dawn]};
      // Only a literal topic reaches comparison. The reason and any
      // additional text in its source stay local. Accounts must be whole.
      expect(sent,mode).toEqual(mode==="control" ? [account,topic] : mode==="excerpt" ? [topic] : []);
    } finally {f.store.close();}
  }
});

test("reader options require a complete original even when a support equals the retained passage",async()=>{
  for(const mode of ["whole","cut","early NUL","unknown"]){
    const f=companionFixture();
    try {
      const {e}=f.seed("blue",at(2),blue,{predicate:"personal_moment"});
      // A legacy support may consist of an entire approved passage
      // without being the complete message that supplied it.
      if (mode==="cut" || mode==="early NUL") f.store.run("UPDATE memory_events SET content=? WHERE id=?",
        blue+(mode==="cut" ? " " : "\0")+"There was a follow-up.",e.id);
      const sent:ReadRequest[]=[];
      f.memory.reader={enabled:()=>true,async score(r){sent.push(r);return [20]}};
      const read=async()=>{
        sent.length=0;
        await f.recall(why,at(12),owner);
        return sent.length;
      };
      expect(await read(),mode).toBe(mode==="whole" || mode==="unknown" ? 1 : 0);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z' WHERE id=?",e.id);
      f.memory.retain();
      if(mode==="unknown") f.store.run("UPDATE memory_events SET metadata_json=NULL WHERE id=?",e.id);
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",e.id).content).toBeNull();
      expect(await read(),mode).toBe(mode==="whole" ? 1 : 0);
    } finally { f.store.close(); }
  }
});

test("a protected MCP owner mapping remains necessary when the reader connects",async()=>{
  const f=scene();
  const app=new App(f.store);
  app.memory=f.memory;
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const mapping=f.actor.workspace_id+"/wren";
  process.env.THE_ATLAS_MCP_OWNER_AGENTS=mapping;
  try {
    const client=atlasCompanion({
      endpoint:"https://example.invalid/mcp",token:f.owner.token,
      companion:true,companion_details:true,embedding_wait_ms:0,
      fetch:(request:Request)=>app.fetch(request),
    });
    const read=()=>client.beforeTurn({thread_id:"home",query:which});
    f.install(choose);
    const initial=await read();
    expect(initial.agent_context).toContain(blue);
    expect(initial.retrieval.reader_status).toBe("scored");
    const observed:boolean[]=[];
    f.install(async (_request,canSend)=>{
      observed.push(canSend());
      await Promise.resolve();
      process.env.THE_ATLAS_MCP_OWNER_AGENTS="";
      observed.push(canSend());
      return undefined;
    });
    await expect(read()).rejects.toThrow();
    expect(observed).toEqual([true,false]);
  } finally {
    f.store.close();
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
  }
});

test("scoring cannot turn a request or an exercise into a personal answer",async()=>{
  const f=scene();
  try {
    const tasks=[
      "Would you let me know when the garden opens at dawn?",
      "Would you inform me when the garden opens at dawn?",
      "Would you alert me just before sunrise when the garden opens?",
      "Would you leave me a note with the opening time for the garden?",
      "Would you bring the blue mug down?", "Would you play music?",
      "Would you find out when the gates open?", "Would you open the garden for me?",
    ];
    f.install(choose);
    for (const query of tasks) {
      const p=await f.ask(query);
      expect(p.companion?.opinions,query).toEqual([]);
      expect(f.calls,query).toEqual([]);
    }
    for (const context of ["For the next line, pretend you are a wildlife guide.",
      "Role-play the next scene with me.", "Do not use our chat history.",
      "I’m passing the keyboard to my neighbor.", "Please don’t use any previous memories."]) {
      for(const query of [why,which,proposal]){
        const result=await f.ask(query,{recent_context:[{role:"user",content:context}]});
        expect(result.retrieval.history_withheld,context).toBe(true);
        expect(result.agent_context??"").not.toMatch(/kitchen|dawn|seedlings/);
        expect(f.calls).toEqual([]);
      }
    }
    for(const content of ["The story was part of my script.", "More details. ".repeat(51)]) {
      await f.ask(which,{recent_context:[{role:"user",content}]});
      await f.ask(proposal,{recent_context:[{role:"assistant",content}]});
      expect(f.calls).toEqual([]);
    }
    await f.ask(proposal,{recent_context:[{role:"assistant",content:"Here are some options."}]});
    expect(f.calls).toHaveLength(1);
  } finally { f.store.close(); }
});

test("a plural possessive keeps the complete account intact only when both nouns are asked for",async()=>{
  const query="When did I visit the cabin with my parents?";
  const account="I visited my parents' cabin on Thursday. I couldn't stay for dinner.";
  for (const text of [account,account.replace("parents'","parents’")]) {
    const f=companionFixture();
    try {
      f.seed("visit",at(1),text,{predicate:"personal_moment"});
      const calls:ReadRequest[]=[];
      f.memory.reader={enabled:()=>true,async score(r){calls.push(r);return [20];}};
      const answer=await f.recall(query,at(12),owner);
      expect(calls).toEqual([{kind:"account",query,texts:[text]}]);
      expect(answer.companion?.recollections?.[0].source.event_id).toBe("visit");
      f.remove("visit");
      expect((await f.recall(query,at(12),owner)).companion?.recollections).toBeUndefined();
      expect(calls).toHaveLength(1);
    } finally {f.store.close();}
  }
  const reader:Reader={enabled:()=>true,score:choose};
  for (const text of ["I visited 'my parents' cabin.","I visited ‘my parents’ cabin.",
      "I visited ＇my parents＇ cabin.",account+" He said 'hello'.",account+" ‘Hello",
      account+" I met my friends' dog.","I wrote parents' cabin.", "I saw my parents'.",
      "I visited my neighbors' cabin.","I visited my parents' flat."]) {
    const review=new Review(query,reader);
    review.account([text],false);
    expect(review.request,text).toBeUndefined();
  }
  const quoted=new Review("When did I visit ‘the cabin’ with my parents?",reader);
  quoted.account([account],false);
  expect(quoted.request).toBeUndefined();
  const views=new Review("Should we open the cabin for my parents?",reader);
  views.topics(["opening my parents' cabin"]);
  expect(views.request).toBeUndefined();
  views.topics(["opening the cabin"]);
  expect(views.request?.kind).toBe("topics");
});

test("one ordinary match can yield to a much stronger eligible account about the same trip",async()=>{
  const q="Where did I wind up spending the night when our ferry got cancelled?";
  const slept="When they cancelled our ferry home I got a lift to my old tutor's house. I slept on his sofa under a patchwork quilt.";
  const plan="After they cancelled our ferry home we thought we'd spend the night at the beach lodge. I joined the queue at reception, but they ran out of rooms before I got to the desk.";
  const f=companionFixture();
  try {
    f.seed("slept",at(4),slept,{predicate:"personal_moment"});
    f.seed("plan",at(1),plan,{predicate:"personal_moment"});
    const read=()=>f.recall(q,at(12),owner);
    const usual=await read();
    expect(usual.companion?.recollections?.[0].source.event_id).toBe("plan");
    const calls:ReadRequest[]=[];
    for (const [scores,source] of [
      [[-19,14],"slept"], [[-19,5],null], [[-19,-17],null],
      [[8,11],"plan"], [[8,14],"slept"], [[8],"plan"],
    ] as const) {
      f.memory.reader={enabled:()=>true,async score(r){calls.push(r);return scores;}};
      const answer=await read();
      expect(calls.splice(0)).toEqual([{kind:"account",query:q,texts:[plan,slept]}]);
      expect(answer.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(source ? [source] : []);
      if (source==="slept") {
        expect(answer.companion?.recollections?.[0].via).toBe("association");
        expect(answer.agent_context).toContain(slept);
        expect(answer.agent_context).not.toContain(plan);
      }
    }
    f.remove("slept");
    f.memory.reader={enabled:()=>true,async score(r){calls.push(r);return [-19];}};
    const after=await read();
    expect(calls).toEqual([{kind:"account",query:q,texts:[plan]}]);
    expect(after.companion?.recollections).toBeUndefined();
    expect(after.agent_context??"").not.toContain(slept);
  } finally { f.store.close(); }
});

test("repeating a detail question is weak support when the reader favors no answer",async()=>{
  const decide=async(query:string,passage:string,score:number,existing=true)=>{
    const review=new Review(query,{enabled:()=>true,async score(){return [score]}});
    expect(review.account([passage],existing)).toBeUndefined();
    await review.score(()=>true);
    return review.account([passage],existing);
  };
  const story="I moved my green garden chair before we left.";
  for (const query of [
    "Where did I move my green garden chair?",
    "Do you remember who moved my green garden chair?",
    "When was my green garden chair moved?",
  ]) {
    expect(await decide(query,story,-0.1),query).toBe(-1);
    expect(await decide(query,story,0),query).toBe(0);
    expect(await decide(query,story,0,false),query).toBe(-1);
  }
  // Repeating one noun is not three distinct clues. A setting in a
  // yes/no question and a request for an explanation use their own rules.
  for (const query of [
    "Where did I put my chair, the chair, my chair?",
    "Where did I drag my garden chair after the street parade?",
    "Did I move the green garden chair when we left?",
    "Why did I move the green garden chair?",
  ]) expect(await decide(query,story,-4),query).toBe(0);
  expect(await decide("Where did I put my chair?",story,-7)).toBe(-1);
  expect(await decide("Which chair did I move?",story,8)).toBe(-1);
});
