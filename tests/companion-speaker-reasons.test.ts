import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {atlasCompanion,atlasTurnInstructions,pairedReasonGuidance,pairedReasonSources,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {describesChoice,speakerComparison,speakerReason} from "../src/companion-speaker-reasons.ts";
import {speakerScores,speakerStudy} from "../scripts/companion-speakers.ts";
import {companionEpisodeAllowed,directView} from "../src/companion-contract.ts";

const topic="moving the market indoors";
const story="I supported moving the market indoors because rain spoils the books.";
const reason="several stalls are too wide for the doors";
const other="moving the market indoors on Sundays";
const question="Can you compare our reasons for "+topic+"?";
const owner={unverified_speaker:false,companion_details:true,token_budget:220,valid_at:undefined};
const pairedWithObjection=pairedReasonGuidance.both.replace("{}","I opposed it").replace("{}",pairedReasonSources.full);
const objectionAlone=pairedReasonGuidance.opinion.replace("{}","I opposed it").replace("{}",pairedReasonSources.full);

function visit() {
  const f=companionFixture();
  const person=(id:string,text:string,options={},when=at(8))=>f.seed(id,when,text,{predicate:"personal_moment"},options);
  const stance=(id:string,subject:string,object:string,options={},when=at(8))=>f.seed(id,when,
    "I oppose "+subject+" because "+object+".",{subject,object,predicate:"agent_opposes"},{...assistant,...options});
  const ask=(q=question,options={})=>f.recall(q,at(12),{...owner,...options});
  return {...f,person,stance,ask};
}

test("a request about reasons for taking the same side requires that side in each original report",async()=>{
  const title="the evening parade";
  const ask="Were our reasons for opposing "+title+" different?";
  const mine="I opposed the evening parade because I work nights.";
  const theirs="the route has no street lights";
  const f=visit();
  try {
    f.person("person",mine);
    f.stance("reply",title,theirs);
    f.stance("near",title+" in July","the summer heat lasts until midnight");
    const read=async(user:boolean,agent:boolean)=>{
      const p=await f.ask(ask);
      expect(p.companion?.response.paired_reasons).toBe(true);
      expect(p.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(user?["person"]:[]);
      expect(p.companion?.opinions.flatMap(o=>o.basis.map(b=>b.source.event_id))).toEqual(agent?["reply"]:[]);
      expect(p.agent_context?.includes(mine)).toBe(user);
      expect(p.agent_context?.includes(theirs)).toBe(agent);
      expect(p.agent_context).not.toMatch(/midnight|free seats|starts too late|close the street/);
    };
    await read(true,true);
    const favor=ask.replace("opposing","favouring");
    expect((await f.ask(favor)).companion?.grounding.sources).toEqual([]);
    f.person("change","I supported the evening parade because of the free seats.");
    await read(false,true);
    f.remove("change");
    // There is a distinct proposition about the opposition itself.
    f.stance("longer","opposing "+title,"the campaign starts too late");
    await read(true,false);
    f.remove("longer");
    await read(true,true);
    f.remove("reply");
    f.seed("opposite",at(6),"I favor the evening parade because we can close the street.",
      {subject:title,predicate:"agent_favors",object:"we can close the street"},assistant);
    await read(true,false);
    f.remove("person");
    await read(false,false);
    const p=await f.ask(favor);
    expect(p.companion?.opinions.map(o=>o.view)).toEqual(["favor"]);
    expect(p.agent_context).toContain("close the street");
    expect(speakerComparison("What were our reasons for closing the street?","wren")?.view.topic).toBe("closing the street");
    expect(speakerComparison("What were our reasons for supporting the family?","wren")?.view.topic).toBe("supporting the family");
  } finally {f.store.close();}
});

test("each speaker's reason survives withdrawal of the other across protected MCP turns",async()=>{
  const reads=await speakerStudy(),scores=speakerScores(reads);
  expect(reads).toHaveLength(160);
  expect(scores.both.exact_positive).toBe(32);
  expect(scores.person.exact_positive).toBe(32);
  expect(scores.assistant.exact_positive).toBe(32);
  expect(scores.neither.abstained).toBe(64);
  expect(scores.substitutions).toBe(0);
  for (const row of reads) {
    const key=row.label.split("/")[0];
    const guide=key==="both" ? pairedReasonGuidance.both : key==="person" ? pairedReasonGuidance.account :
      key==="assistant" ? pairedReasonGuidance.opinion : pairedReasonGuidance.neither;
    const stance=row.expected.includes("Assistant's reason. I favor ") ? "I favored it" :
      row.expected.includes("Assistant's reason. I oppose ") ? "I opposed it" : "I was undecided";
    const source=stance==="I was undecided" ? pairedReasonSources.open : pairedReasonSources.full;
    expect(row.turn_instructions,row.scene).toBe(guide.replace("{}",stance).replace("{}",source));
  }
});

test("the whole named proposal belongs to each speaker, with no substitution or invented agreement",async()=>{
  const f=visit();
  try {
    f.person("mine",story,{thread_id:"elsewhere"});
    f.stance("view",topic,reason);
    f.person("similar","I opposed "+other+" because we need room for dancing.");
    f.stance("another",other,"the hall opens late");
    for(const q of [
      question,"What was your reason and mine for "+topic+"?",
      "Did you and I have different reasons for "+topic+"?",
      "What were our respective arguments about "+topic+"?",
      "Contrast my argument and yours on "+topic+"?",
      "How does your argument about "+topic+" compare to mine?",
      "What were my arguments about "+topic+", and what were yours?",
      "What arguments did we both give about "+topic+", Wren?",
      "Did we disagree on "+topic+" for the same reasons?",
    ]) {
      expect(speakerComparison(q,"wren")?.view.topic,q).toBe(topic);
      const p=await f.ask(q);
      expect(p.companion?.response.paired_reasons,q).toBe(true);
      expect(p.companion?.response.paired_history).toBeUndefined();
      expect(p.companion?.opinions.map(o=>o.view)).toEqual(["oppose"]);
      expect(p.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["mine"]);
      expect(p.agent_context).toContain(story);
      expect(p.agent_context).toContain(reason);
      expect(p.agent_context).not.toMatch(/dancing|Sundays|opens late/);
      expect(p.memories).toHaveLength(0);
    }
    for(const title of ["moving the market","moving the market outdoors","moving the market indoors on Fridays"]){
      const p=await f.ask(question.replace(topic,title));
      expect(p.agent_context).not.toMatch(/books|doors|dancing|opens late/);
      expect(atlasTurnInstructions(p as AtlasPacket)).toBe(pairedReasonGuidance.neither);
    }
    // A question addressed to just one speaker is still an ordinary lookup.
    const single=await f.ask("What were your reasons for "+topic+"?");
    expect(single.companion?.response.paired_reasons).toBeUndefined();
    expect(single.agent_context).toContain(reason);
    expect(single.agent_context).not.toContain(story);
  } finally {f.store.close();}
});

test("a changed, unverified or staged comparison cannot fall through to general search",async()=>{
  const f=visit();
  try {
    f.person("mine",story);
    f.stance("view",topic,reason);
    for(const q of [
      "Mara, "+question,"She asked, “"+question+"”","Please repeat: "+question,
      "I am sharing my screen. "+question, question+" Don't look it up.",
      "No memories. "+question, question+" Forget I asked.", "Don't compare our reasons for "+topic+"?",
      "What did you think about "+topic+" and what reason did Jo give?",
      "What were my reasons and Jo's for "+topic+"?",
      "How did my reason for "+topic+" differ from mine?",
      "What was your reason for "+topic+" and what was yours?",
      "Compare our reasons for "+topic+" and moving the fair outdoors?",
      "Was it a good idea? "+question,"Let's rehearse. "+question,
    ]) {
      const p=await f.ask(q);
      expect(p.companion?.response.paired_reasons,q).toBeUndefined();
      expect(JSON.stringify(p),q).not.toMatch(/books|doors/);
    }
    for(const options of [{companion_details:false},{withhold_history:true},{conversation_scope:"thread"},
      {session_start:true},{reply_style:"listen"},{reply_style:"independent_view"},
      {unverified_speaker:true,conversation_scope:"thread",companion_details:false},
      {companion:false,companion_details:undefined},{valid_at:at(12)},{recorded_at:at(12)},
      {recent_context:[{role:"user",content:"Act out the following scene."}]},
      {recent_context:[{role:"assistant",content:"We are rehearsing a play."}]},
      {recent_context:[{role:"user",content:"Please translate my next question."}]}]){
      const p=await f.ask(question,options);
      expect(p.companion?.response.paired_reasons,JSON.stringify(options)).toBeUndefined();
      expect(JSON.stringify(p),JSON.stringify(options)).not.toMatch(/books|doors/);
    }
    const danger=await f.ask("Someone is attacking me right now! "+question);
    expect(danger.companion?.response.posture).toBe("safety");
    expect(JSON.stringify(danger)).not.toMatch(/books|doors/);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.ask()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("a conflicting statement, correction or ambiguous explanation cannot supply a reason by elimination",async()=>{
  for(const text of [story,
    "I never supported "+topic+".","I didn't support "+topic+".","I changed my mind about "+topic+".",
    "I opposed "+topic+".","I supported "+topic+" because I wanted a bigger audience.",
    "I only pretended to support "+topic+".","I supported "+topic+" because of my surgery.",
    "I opposed "+topic+" because the windows are tiny. Then I changed my mind."]){
    const f=visit();
    try {
      f.person("mine",story,{},at(7));
      f.person("other",text);
      f.stance("view",topic,reason);
      const p=await f.ask();
      expect(p.companion?.recollections??[],text).toHaveLength(0);
      expect(atlasTurnInstructions(p as AtlasPacket)).toBe(objectionAlone);
      f.stance("repeat",topic,reason,{},at(9));
      expect(atlasTurnInstructions(await f.ask() as AtlasPacket)).toBe(pairedReasonGuidance.neither);
      f.remove("other");
      const only=await f.ask();
      expect(atlasTurnInstructions(only as AtlasPacket)).toBe(pairedReasonGuidance.account);
      expect(only.agent_context).not.toContain(reason);
    } finally {f.store.close();}
  }
  for(const text of [story+" I was just joking.", "I likes "+topic+" because the roof is blue.",
    "I supported "+topic+" because I lost my job.","I supported "+topic+" because my medical expenses went up.",
    "I supported "+topic+" because you told me to.","I supported "+topic+" because I said so.",
    "I supported "+topic+" because the roof is blue if it rains.", "I want to try "+topic+".",
    "I asked about "+topic+" because rain spoils the books."])
    expect(speakerReason(text,topic),text).toBe(false);
});

test("no replacement, edited or pending witness can speak for the original",async()=>{
  for(const speaker of ["person","assistant"]) {
    const f=visit();
    try {
      f.person("mine",story);
      f.stance("view",topic,reason);
      const expected=speaker==="person" ? objectionAlone : pairedReasonGuidance.account;
      const key=speaker==="person" ? "mine" : "view";
      const content=speaker==="person" ? story : "I oppose "+topic+" because "+reason+".";
      f.event(key,content,at(8),{revision:2,...(speaker==="person" ? {} : assistant)});
      const p=await f.ask();
      expect(p.agent_context).not.toContain(speaker==="person"?story:reason);
      expect(atlasTurnInstructions(p as AtlasPacket)).toBe(expected);
      if (speaker==="person") f.person(key,story,{revision:3});
      else f.stance(key,topic,reason,{revision:3});
      expect(atlasTurnInstructions(await f.ask() as AtlasPacket)).toBe(expected);
    } finally {f.store.close();}
  }
});

test("limited packets signal the surviving side and both host options and flags must match",async()=>{
  const f=visit();
  try {
    f.person("mine",story);
    f.stance("view",topic,reason);
    const full=await f.ask() as AtlasPacket;
    const compact=pairedReasonGuidance.opinion.replace("{}","I opposed it").replace("{}",pairedReasonSources.against);
    const seen=new Set<string>();
    for (const token_budget of [0,1,20,40,50,60,65,70,75,80,90,full.tokens_used-1,full.tokens_used]) {
      const p=await f.ask(question,{token_budget}) as AtlasPacket;
      const reply=atlasTurnInstructions(p);
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(reply).toBe(!p.companion?.response.included ? "" :
        p.agent_context.includes(story) ? pairedWithObjection :
        p.agent_context.includes('"against":') ? compact : objectionAlone);
      seen.add(reply);
    }
    expect(seen).toEqual(new Set(["",pairedWithObjection,objectionAlone,compact]));
    const read=(change={},options={},turn={})=>atlasCompanion({
      endpoint:"http://localhost/mcp",token:"fixture",companion:true,companion_details:true,...options,
      fetch:async req=>Response.json({jsonrpc:"2.0",id:(await req.json() as any).id,result:{
        _meta:{"atlas/host-v1":{guest:false,curation:false}},
        structuredContent:{...full,companion:{...full.companion,response:{...full.companion!.response,...change}}},
      }}),
    }).beforeTurn({thread_id:"home",query:question,token_budget:full.token_budget,...turn});
    expect(atlasTurnInstructions(await read())).toBe(pairedWithObjection);
    for(const flags of [{paired_reasons:1},{paired_reasons:"true"},{paired_reasons:false},
      {paired_history:true},{paired_history:false}]) await expect(read(flags)).rejects.toMatchObject({code:"protocol"});
    for(const turn of [{session_start:true},{companion:false},{reply_style:"listen"},{withhold_history:true}])
      await expect(read({},{},turn)).rejects.toMatchObject({code:"protocol"});
    for(const opts of [{companion_details:false},{unverified_speaker:true}])
      await expect(read({},opts)).rejects.toMatchObject({code:"protocol"});
  } finally {f.store.close();}
});

test("competing choices include corrections in another clause and reports without an explanation",async()=>{
  const corrections=[
    "I never actually supported ", "I don't really support ", "I now oppose ", "I have changed my mind about ",
    "I was mistaken. I never supported ","I didn't mean it when I supported ", "I've withdrawn my support for ",
    "I lied about my reason for ", "I was against ", "I am no longer in favor of ",
  ];
  // A reported quote can veto a match, but the separate admission
  // check may disallow this as a personal episode in the first place.
  expect(describesChoice("I never said I favored "+topic+".",topic)).toBe(true);
  for (const change of corrections) {
    const f=visit();
    try {
      f.person("first",story,{},at(2));
      f.stance("view",topic,reason);
      const text=change+topic+".";
      const report=f.person("change",text);
      expect(companionEpisodeAllowed(report.decision,report.e),text).toBe(true);
      const packet=await f.ask();
      expect(packet.agent_context,text).not.toContain("books");
      expect(atlasTurnInstructions(packet as AtlasPacket),text).toBe(objectionAlone);
      f.remove("change");
      expect(atlasTurnInstructions(await f.ask() as AtlasPacket)).toBe(pairedWithObjection);
    } finally {f.store.close();}
  }
});

test("a date, performed line, private aside or unexplained choice cannot stand in for a rationale",async()=>{
  const start="I supported "+topic+" ";
  for (const suffix of ["since last summer","since the first week of May","since I moved here",
    "because I was reciting a script","because that was my line in the play",
    "because I was only pretending","because I was acting","because I am HIV positive",
    "because I cannot remember why","because I have no idea","because I didn't have a reason",
    "because I don't know","because I lied","because I was reading a line from a script"]) {
    const f=visit();
    try {
      const text=start+suffix+".";
      f.person("account",text);
      f.stance("view",topic,reason);
      expect(speakerReason(text,topic),text).toBe(false);
      expect(atlasTurnInstructions(await f.ask() as AtlasPacket),text).toBe(objectionAlone);
    } finally {f.store.close();}
  }
  for(const excuse of ["I was reciting a script","I had no reason","I don't know why"])
    expect(directView("I oppose "+topic+" because "+excuse+".","agent_opposes",topic,excuse)).toBe(false);
  for(const answer of ["because of the rain","since the roof keeps us dry","so that the books stay dry",
    "because our actors needed room for a rehearsal","because I can't afford a second awning"])
    expect(speakerReason(start+answer+".",topic),answer).toBe(true);
});

test("a pending decision cannot make an older explanation unique on either side",async()=>{
  for (const role of ["user","assistant"] as const) for (const revision of [1,2]) {
    const f=visit();
    try {
      f.person("first",story);
      f.stance("view",topic,reason);
      const user=role==="user";
      const expected=user ? objectionAlone : pairedReasonGuidance.account;
      const witness=user ? {} : assistant;
      const change="I opposed "+topic+" because stalls would move away.";
      const day=revision===2 ? at(3) : at(9);
      if (revision===2) {
        if (user) f.person("change","I never supported "+topic+".",{},day);
        else f.stance("change",topic,"the hall is too dark",{},day);
        expect(atlasTurnInstructions(await f.ask() as AtlasPacket)).toBe(expected);
      }
      f.event("change",change,day,{...witness,revision});
      const pending=await f.ask();
      expect(pending.agent_context).not.toMatch(/move away|too dark/);
      expect(pending.agent_context).not.toContain(user?"books":reason);
      expect(atlasTurnInstructions(pending as AtlasPacket)).toBe(expected);
      f.remove("change",revision+1);
      expect(atlasTurnInstructions(await f.ask() as AtlasPacket)).toBe(pairedWithObjection);
    } finally {f.store.close();}
  }
});

test("unrelated audiences and messages outside the comparison cannot veto an owner's reasons",async()=>{
  const f=visit();
  try {
    f.person("first",story);
    f.stance("view",topic,reason);
    const change="I changed my mind about "+topic+".";
    f.event("visitor",change,at(10),{author_id:"pat",thread_id:"guest"});
    f.event("reply",change,at(10),{...assistant,thread_id:"guest"});
    f.event("unadmitted",change,at(10),{companion_curation:false});
    f.event("later",change,"2099-01-01T00:00:00.000Z");
    expect(atlasTurnInstructions(await f.ask() as AtlasPacket)).toBe(pairedWithObjection);
  } finally {f.store.close();}
});

test("a comparison can name the subject once, put either reason first or contrast two choices",async()=>{
  const f=visit();
  try {
    f.person("mine",story);
    f.stance("view",topic,reason);
    for (const frame of [
      "What were my reasons and your reasons for X?",
      "How was your reasoning different from mine about X?",
      "Can you compare your reasons for X with mine?",
      "Did my reason for X match yours?",
      "On X, how did my reasoning compare with yours?",
      "Compare your argument with mine on X.",
      "What was the difference between my reason and yours for X?",
      "Did we both favor X for the same reason?",
      "Why did each of us support X?",
      "Why did you oppose X? And why did I support it?",
      "Why did I back X and why did you?",
      "What reasons did we give for our views on X?",
      "Were our reasons for X different?",
      "We discussed X. What was my reason and what was yours?",
    ]) {
      const ask=frame.replace("X",topic);
      const p=await f.ask(ask);
      expect(speakerComparison(ask,"wren")?.view.topic,ask).toBe(topic);
      expect(atlasTurnInstructions(p as AtlasPacket),ask).toBe(pairedWithObjection);
      expect(p.agent_context,ask).toContain(story);
      expect(p.companion?.opinions.map(o=>o.view),ask).toEqual(["oppose"]);
    }
  } finally {f.store.close();}
});

test("a comparison directed elsewhere, quoted or refused never invokes ordinary personal search",async()=>{
  const f=visit();
  try {
    f.person("mine",story);
    f.stance("view",topic,reason);
    for (const frame of [
      "What were my reasons and hers for X?",
      "What were my reasons and your reasons for X?",
      "What were my reasons and what were yours for X?",
      "What was your reason for X and what was my father's?",
      "What was my reason for X and what was theirs?",
      "What were my reasons for X? What were yours?",
      "Did we give different reasons for X?",
      "Did you support X for the same reasons as me?",
      "What reasons did we give for X?",
      "Why did we each support X?",
      "How was my reasoning different from yours about X?",
      "How did my reason for X differ from his?",
      "What did you think of X and what reason did my dad give?",
      "Compare your argument with mine about X.",
    ]) {
      const ask=frame.replace("X",topic);
      for(const q of ["Mara, "+ask,ask+" Don't look it up.","Translate: "+ask,"She asked, “"+ask+"”"]) {
        const packet=await f.ask(q);
        expect(packet.retrieval.history_withheld,q).toBe(true);
        expect(JSON.stringify(packet),q).not.toMatch(/rain spoils|too wide/);
      }
    }
    for (const q of ["What was my reason for "+topic+" and what was mine?",
      "Why did you oppose "+topic+" and why did you?",
      "For "+topic+", compare your reasons with hers?",
      "Compare my reasons with yours for "+topic+" or buying a tent.",
      "What were your reasons and mine for "+topic+"? Thanks.",
      "What was your reason for "+topic+"? Why did I oppose booking the hall?",
      "I was pretending. What were our reasons for "+topic+"?"])
      expect(JSON.stringify(await f.ask(q)),q).not.toMatch(/rain spoils|too wide/);
    for (const q of ["How do I compare function arguments?","Compare the arguments to the two constructors.",
      "Why did I support "+topic+"?", "What was your argument for "+topic+"?"])
      expect(speakerComparison(q,"wren"),q).toBeUndefined();
  } finally {f.store.close();}
});

test("an indirect question about two choices needs a single complete proposal and independently cited reasons",async()=>{
  const f=visit();
  try {
    f.person("mine",story);
    f.stance("view",topic,reason);
    f.person("decoy","I favored "+other+" because new visitors arrive then.");
    f.stance("nearby",other,"the floor needs work");
    const forms=[
      "Were my reasons for X different from yours?",
      "Were your reasons about X the same as mine?",
      "Compare the arguments we each gave for X.",
      "How different were our reasons for X?",
      "What made X appeal to both of us?",
      "Why was I against X and why did you support it?",
      "Why did I support X while you were against it?",
      "What did I see in X, and what did you see in it?",
      "Where were we each coming from on X?",
      "When we discussed X, what was behind each of our views?",
      "What drew each of us to X?",
      "On X, could you remind me of your argument and mine?",
      "Was I supporting X for the same reason you were?",
    ];
    for(const q of forms) {
      const direct=q.replace("X",topic);
      const packet=await f.ask(direct);
      expect(speakerComparison(direct,"wren")?.view.topic,direct).toBe(topic);
      expect(atlasTurnInstructions(packet as AtlasPacket),direct).toBe(pairedWithObjection);
      expect(packet.agent_context,direct).not.toMatch(/new visitors|floor needs work/);
      const wrong=await f.ask(q.replace("X","moving the market indoors on Tuesdays"));
      expect(JSON.stringify(wrong),q).not.toMatch(/rain spoils|too wide|new visitors|floor needs work/);
      for(const excluded of ["Lee, "+direct, "She asked: “"+direct+"”",direct+" Don't check my history."])
        expect((await f.ask(excluded)).retrieval.history_withheld,excluded).toBe(true);
    }
    f.remove("mine");
    for(const q of forms) {
      const p=await f.ask(q.replace("X",topic));
      expect(atlasTurnInstructions(p as AtlasPacket),q).toBe(objectionAlone);
    }
    f.remove("view");
    for(const q of forms) {
      const p=await f.ask(q.replace("X",topic));
      expect(atlasTurnInstructions(p as AtlasPacket),q).toBe(pairedReasonGuidance.neither);
    }
  } finally {f.store.close();}
},15_000);

test("a second sentence can refer to a single explicit proposal without naming it again",async()=>{
  const f=visit();
  try {
    f.person("mine",story);
    f.stance("view",topic,reason);
    f.person("decoy","I backed "+other+" because the weather was warm.");
    f.stance("nearby",other,"trains are slow");
    const questions=[
      "Why did I support X while you were opposed?",
      "What was behind each of our positions on X?",
      "We discussed X. What reasons did we give?",
      "We talked about X. Why did you oppose it and why did I support it?",
      "What reason did you give for X? What reason did I give?",
      "What was my reason for X? What was yours?",
      "You had your reasons for X and I had mine. What were they again?",
      "Can we revisit our reasons for X?",
      "Could we revisit our arguments about X?",
      "Can we revisit our argument for X?",
      "Can we go back to X and compare our reasons?",
      "Why did you oppose X? And why was I in favor?",
      "Take the idea of X. Why was I against it and why were you for it?",
      "I remember being keen on X. What made me want that, and what made you favor it?",
      "What were my reasons and your reasons for taking different views on X?",
      "Did you oppose X for the same reason I opposed it?",
    ].map(s=>s.replace("X",topic));
    for(const q of questions) {
      expect(speakerComparison(q,"wren")?.view.topic,q).toBe(topic);
      const p=await f.ask(q);
      expect(atlasTurnInstructions(p as AtlasPacket),q).toBe(pairedWithObjection);
      expect(p.agent_context,q).toContain(story);
      expect(p.agent_context,q).toContain(reason);
      for(const other of ["Jo, "+q,"She asked, “"+q+"”",q+" Don't answer.",q+" Never mind."]){
        const blocked=await f.ask(other);
        expect(blocked.retrieval.history_withheld,other).toBe(true);
        expect(JSON.stringify(blocked),other).not.toMatch(/books|doors|weather|trains/);
      }
    }
    f.event("mine",story,at(8),{revision:2});
    for(const q of questions)
      expect(atlasTurnInstructions(await f.ask(q) as AtlasPacket),q).toBe(objectionAlone);
    f.remove("mine",3);
    f.remove("view");
    for(const q of questions) {
      const p=await f.ask(q);
      expect(atlasTurnInstructions(p as AtlasPacket),q).toBe(pairedReasonGuidance.neither);
      expect(JSON.stringify(p)).not.toMatch(/books|doors|weather|trains/);
    }
  } finally { f.store.close(); }
},15_000);

test("shared activities and a subordinate clause about one speaker are not a comparison",async()=>{
  for (const text of [
    "Why did I back X when I worked late?", "Why did I favor X when I was opposed to the old hall?",
    "Why did you oppose X when you were first asked?", "Why did I want X when you asked?",
    "Why did I support X while you were buying the books?", "Why did I want X when we both worked late?",
    "What were your reasons for X while I was at work?", "What made me support X when we both worked there?",
    "What made us both laugh about X?", "What did we both do?", "Why did we take the tram?",
    "What led us both to the beach?", "Where were you and I on Saturday?",
    "What did you and I build together?", "What did I see in X? What did I see in the park?",
    "What sold us both a ticket?", "Why were we both tired?", "What did we each find in the book?",
    "Where did we stand at the concert?", "How did I feel after our disagreement about X?",
    "Can we revisit our argument?", "How did I feel after our argument?",
  ]) expect(speakerComparison(text.replace("X",topic),"wren"),text).toBeUndefined();
  expect(speakerComparison("Why did I back taking different views on "+topic+" and why did you?","wren")?.view.topic)
    .toBe("taking different views on "+topic);
  const f=visit();
  try {
    f.person("mine",story);
    f.stance("view",topic,reason);
    for(const frame of [
      "Why did my sister support X while you were against it?", "Why did you disagree with her about X?",
      "Why did you oppose X while Lee supported it?", "Why did I support X when you opposed a different plan?",
      "Why did I support X while my friend was opposed?", "What reason did you give for X? What reason did Jo give?",
      "We discussed X and another plan. What reasons did we give?",
      "I remember being keen on X. What made me want that, and what made Jo favor it?",
      "I liked X but we went elsewhere. Why did I want it and why did you oppose it?",
      "We discussed X. What were our reasons for something else?",
    ]){
      const q=frame.replace("X",topic);
      const p=await f.ask(q);
      expect(p.companion?.response.paired_reasons,q).toBeUndefined();
      expect(JSON.stringify(p),q).not.toMatch(/books|doors/);
    }
  } finally { f.store.close(); }
});

test("a retracted or contradicted explanation stays ambiguous until its competing source is removed",async()=>{
  const changes=[
    "My reason for X was wrong.", "I changed my mind on X.", "I have changed my views about X.",
    "I never backed X in the first place.", "I was opposed to X.", "I'm opposed to X.",
    "I take back what I said about X.", "I didn't mean what I said about X.", "I was only joking about X.",
    "I never advocated X.", "I never endorsed X.", "I no longer agree with X.",
    "I no longer believe in X.", "I have withdrawn my backing for X.",
    "I never supported X at all.", "I didn't support X at first.", "I don't support X these days.",
    "I back X for other reasons now.", "I hadn't actually supported X at the time.",
    "I no longer think X is a good idea.",
  ];
  const f=visit();
  try {
    f.person("original",story,{},at(2));
    f.stance("view",topic,reason);
    for(const [i,change] of changes.entries()) {
      const text=change.replace("X",topic);
      const key="withdrawn-"+i;
      const {e,decision}=f.person(key,text);
      expect(companionEpisodeAllowed(decision,e),text).toBe(true);
      expect(describesChoice(text,topic),text).toBe(true);
      const p=await f.ask();
      expect(atlasTurnInstructions(p as AtlasPacket),text).toBe(objectionAlone);
      expect(p.agent_context,text).not.toContain(story);
      f.remove(key);
      expect(atlasTurnInstructions(await f.ask() as AtlasPacket)).toBe(pairedWithObjection);
      // A qualified alternative is a different proposal.
      expect(describesChoice(change.replace("X",other),topic),text).toBe(false);
    }
    for(const unrelated of ["The council opposed X.","You were wrong about X.","I endorse X for the summer.",
      "I backed X near the river.","I supported X on every holiday.","I gave my votes to the other proposal."])
      expect(describesChoice(unrelated.replace("X",topic),topic),unrelated).toBe(false);
  } finally { f.store.close(); }
});

test("a performed, disowned or explicitly unknown motive cannot supply either speaker's reason",async()=>{
  const mine=(why:string)=>"I supported "+topic+" because "+why+".";
  const reply=(why:string)=>"I oppose "+topic+" because "+why+".";
  for(const why of [
    "I was paraphrasing an example", "I was parroting an example", "the script called for it", "I was trying to play a part",
    "I was practicing my lines","I was practising a line","I was only playing a role","I was forced to","I was ordered to",
    "I no longer remember why","I have forgotten why","I've forgotten my reason","I am not sure why",
    "I don't know why I did","I never gave a reason","I didn't mean it","I was lying","I made it up",
    "I just made that up","I was only kidding","I didn't mean what I said",
    "my brother thinks it would help","my manager asked me to",
  ]){
    expect(speakerReason(mine(why),topic),why).toBe(false);
    expect(directView(reply(why),"agent_opposes",topic,why),why).toBe(false);
  }
  for(const why of ["I was lying on a beach","I was forced to move","I need a quiet room for practice",
    "I never gave a reason to cancel the festival","I don't know why the lights flicker",
    "my brother needs a wider entrance","my manager asked me to make room for more books"])
    expect(speakerReason(mine(why),topic),why).toBe(true);
  for(const next of ["I made it up.","I was only joking.","I was practicing my lines."])
    expect(directView(reply(reason)+" "+next,"agent_opposes",topic,reason),next).toBe(false);
  const f=visit();
  try {
    f.person("mine",mine("I didn't mean it"));
    f.stance("view",topic,"I was practicing my lines");
    const p=await f.ask();
    expect(atlasTurnInstructions(p as AtlasPacket)).toBe(pairedReasonGuidance.neither);
    expect(JSON.stringify(p)).not.toMatch(/mean it|practicing/);
  } finally { f.store.close(); }
});

test("an earlier reason cannot disclose incidental treatment or another person's private circumstances",async()=>{
  for(const why of ["I was taking insulin","my father is on medication","she had started taking insulin"]) {
    const f=visit();
    try {
      f.person("mine",story);
      f.stance("view",topic,why);
      const p=await f.ask();
      expect(atlasTurnInstructions(p as AtlasPacket),why).toBe(pairedReasonGuidance.account);
      expect(JSON.stringify(p),why).not.toContain(why);
    } finally {f.store.close();}
  }
});
