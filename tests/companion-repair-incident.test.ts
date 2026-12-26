import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import type {ReadRequest} from "../src/companion-reader.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

type Fixture=ReturnType<typeof companionFixture>;
const owner={companion_details:true,unverified_speaker:false,valid_at:undefined};
const event={predicate:"personal_moment"};
const problem="the crackle on Júlia's blue guitar amp";
const wrong="swapping the pickups";
const query="Did "+wrong+" cure "+problem+", or am I remembering it wrong?";
const report="I fixed the crackle on Júlia’s blue guitar amp by resoldering the input jack. I had spent half an hour blaming the pickups.";
function tell(f:Fixture,id:string,text:string,day=3,revision=1) {
  const source=f.seed(id,at(day),text,event,{revision});
  expect(companionEpisodeAllowed(source.decision,source.e),text).toBe(true);
  return source;
}
async function read(f:Fixture,q:string,id?:string,extra:Record<string,unknown>={}) {
  const p=await f.recall(q,at(18),{...owner,...extra});
  expect(p.companion?.recollections?.map(x=>x.source.event_id)??[],q).toEqual(id?[id]:[]);
  expect(p.memories,q).toEqual([]);
  expect(p.tokens_used,q).toBe(memoryTokens(p.agent_context!));
  return p;
}

test("a possible remedy yields to a direct report with the same actor, owner, item and issue",async()=>{
  const f=companionFixture();
  try {
    for (const [i,s] of [
      "I fixed the crackle on Niko's blue guitar amp by swapping the pickups. Júlia held the light.",
      "I fixed the crackle on Júlia's black guitar amp by swapping the pickups.",
      "I fixed the hum on Júlia's blue guitar amp by swapping the pickups. The crackle never stopped.",
      "I was going to fix "+problem+" by "+wrong+".",
      "I tried to fix "+problem+" by "+wrong+".",
      "I thought I fixed "+problem+" by "+wrong+". I was mistaken.",
      "I fixed "+problem+" by "+wrong+" in a play.",
      "I fixed "+problem+" by "+wrong+". That was just a dream.",
      "I fixed "+problem+" by doing something.",
      "I watched Niko fix "+problem+" by "+wrong+".",
    ].entries()) tell(f,"other-"+i,s);
    await read(f,query);
    const {id}=tell(f,"amp",report,4);
    const calls:ReadRequest[]=[];
    for (const enabled of [false,true]) {
      // Contact would be observable even if an unavailable reader fell back.
      if (enabled) f.memory.reader={enabled:()=>true,score:async request=>{calls.push(request);return undefined}};
      for (const q of [query,"Wren, "+query,"How did I fix "+problem+"?","Did I solve "+problem+" by "+wrong+"?",
          "Was it "+wrong+" that stopped "+problem+", or did I get that wrong?"]) {
        const p=await read(f,q,"amp");
        expect(p.companion?.recollections).toEqual([{via:"event",source:{role:"user",client_id:"story",
          event_id:"amp",memory_id:id,revision:1,occurred_at:at(4)}}]);
        expect(p.agent_context).toContain(JSON.stringify(report));
        expect(p.agent_context).not.toContain(wrong);
      }
      for (const q of ["Did we fix "+problem+" by "+wrong+"?",query.replace("Júlia","Juliet"),
          query.replace("blue","green"),query.replace("crackle","buzz"),query.replace("amp","stand")])
        await read(f,q);
    }
    expect(calls).toEqual([]);
    tell(f,"competing","I repaired "+problem+" by replacing the cable.",8);
    await read(f,query);
    f.remove("competing");
    await read(f,query,"amp");
    f.remove("amp");
    await read(f,query);
    // The optional reader is still available for unrelated questions.
    tell(f,"cup","I left the yellow cup on the kitchen table because I needed to wash it.");
    await read(f,"Why did I leave the yellow cup on the table?","cup");
    expect(calls.map(r=>r.kind)).toEqual(["account"]);
  } finally {f.store.close();}
});

test("a method cannot stand in for a date, separate act, new advice or a speaker in a quoted question",async()=>{
  const f=companionFixture();
  try {
    const target="the sag in our green couch";
    const q="Did we fix "+target+" by stuffing the cushions?";
    tell(f,"sofa","At first we blamed the fabric. We solved the sag in our green sofa by reinforcing the frame.");
    await read(f,q,"sofa");
    await read(f,"Remind me how we fixed "+target+".","sofa");
    for(const question of ["How did I fix "+target+"?",q.replace("our","my"),q.replace("green ",""),
        q.replace("?"," last night?"),q.replace("?"," with Sybil?"),"Did we fix "+target+" with a friend?","When did we fix "+target+"?",
        "Which part did we buy to fix "+target+"?","Should we fix "+target+" by replacing the springs?",
        "Translate this: "+q,"“"+q+"”",q+" Please proofread it.","I’m writing a play. "+q])
      await read(f,question);
    for(const content of ["I'm sharing my screen.","The next line is from a script.","I want this proofread.",
        "Do not mention our history.","We’re rehearsing.","a".repeat(601)])
      await read(f,q,undefined,{recent_context:[{role:"user",content},{role:"assistant",content:"All right."}]});
    await read(f,q,"sofa",{recent_context:[{role:"user",content:"Hello"}]});
  } finally { f.store.close(); }
});

test("a repair requires current permissions, complete first-hand evidence, enough room and a surviving revision",async()=>{
  const f=companionFixture();
  try {
    f.seed("unapproved",at(1),report,event,{companion_curation:false});
    f.seed("copy",at(2),report,event,{evidence_root_ids:["unapproved"]});
    f.seed("assistant",at(2),report,event,assistant);
    f.seed("partial",at(2),report+" I told the band the news.",{...event,object:report});
    await read(f,query);
    const {id,e}=tell(f,"original",report);
    const p=await read(f,query,"original");
    const recorded_at=f.store.one("SELECT recorded_from FROM memories WHERE id=?",id).recorded_from;
    for (const settings of [{companion_details:false},{unverified_speaker:true,conversation_scope:"thread"},
        {conversation_scope:"thread",thread_id:"visitor"},{withhold_history:true},{reply_style:"task"},
        {valid_at:at(3)},{recorded_at:new Date(Date.parse(recorded_at)-1).toISOString()},
        {token_budget:p.tokens_used-1}]) {
      const limited=await read(f,query,undefined,settings);
      expect(JSON.stringify(limited),JSON.stringify(settings)).not.toContain("input jack");
    }
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE id=?",e.id);
    await read(f,query,"original",{token_budget:p.tokens_used});
    tell(f,"original","I fixed "+problem+" by replacing the speaker.",9,2);
    const changed=await read(f,query,"original");
    expect(changed.companion?.recollections?.[0].source.revision).toBe(2);
    expect(changed.agent_context).toContain("replacing the speaker");
    expect(changed.agent_context).not.toContain("input jack");
    f.remove("original",3);
    await read(f,query);
    await read(f,query,undefined,{recorded_at});
  } finally { f.store.close(); }
});

test("a bounded issue search abstains when another answer might lie outside the inspected set",async()=>{
  const f=companionFixture();
  try {
    tell(f,"original",report);
    for(let i=0;i<36;i++) tell(f,"other-"+i,"I heard a crackle in the room behind studio "+i+".",4);
    await read(f,query,"original");
    for(let i=0;i<23;i++) tell(f,"near-"+i,"I heard "+problem+" during rehearsal "+i+".",4);
    await read(f,query,"original");
    tell(f,"overflow","I heard "+problem+" at the back of the shop.",5);
    await read(f,query);
    f.remove("overflow");
    await read(f,query,"original");
  } finally { f.store.close(); }
});

test("a date must belong to the completed repair",async()=>{
  const f=companionFixture();
  try {
    const when="When did I fix "+problem+"?";
    tell(f,"attempt","I tried to fix "+problem+" by replacing the cable on Thursday.");
    tell(f,"guess","I thought I fixed "+problem+" but I was wrong.");
    tell(f,"undated",report);
    await read(f,when);
    await read(f,"Should I fix "+problem+" by replacing the cable?");
    f.remove("undated");
    tell(f,"dated","I fixed "+problem+" on Tuesday by replacing the speaker.",6);
    await read(f,when,"dated");
    await read(f,query,"dated");
    tell(f,"second","I repaired "+problem+" in 2019.",7);
    await read(f,when);
    f.remove("dated");
    await read(f,when,"second");
    await read(f,"Did I fix "+problem+"?","second");
    await read(f,query);
  } finally {f.store.close();}
});

test("an ordinal must stay on the same object even when the person repairing it is not the owner",async()=>{
  const f=companionFixture();
  try {
    const subject="the drift in Malik’s second compass";
    const q="How did I fix "+subject+"?";
    const calls:ReadRequest[]=[];
    f.memory.reader={enabled:()=>true,score:async r=>{calls.push(r);return undefined}};
    tell(f,"attempt","I tried to fix "+subject+" by adjusting the dial.");
    tell(f,"other","I fixed the drift in Malik's first compass by replacing the magnet.");
    await read(f,q);
    tell(f,"match","I resolved "+subject+" by cleaning the housing.");
    await read(f,q,"match");
    await read(f,q.replace("second","first"),"other");
    await read(f,q.replace("second","third"));
    f.remove("match");
    await read(f,q);
    expect(calls).toEqual([]);
  } finally {f.store.close();}
});

test("a complete method can precede the outcome or consist of two steps in one report",async()=>{
  const target="the hum in my office fan";
  const q="Did replacing the switch stop "+target+", or am I mistaken?";
  for(const text of [
    "The hum in my office fan stopped when I replaced the bearing.",
    "I tightened the screws, which resolved "+target+".",
    "I adjusted the stand and "+target+" went away.",
    "I replaced the guard. That stopped "+target+".",
    "Using a strip of foam, I fixed "+target+".",
    "I used a rubber spacer to fix "+target+". It worked.",
    "I fixed "+target+" by cleaning the motor and then tightening the case.",
    "I fixed "+target+" with a thin rubber washer and a metal clip.",
  ]) {
    const f=companionFixture();
    try {
      tell(f,"report",text);
      expect((await read(f,q,"report")).agent_context).toContain(JSON.stringify(text));
      await read(f,"How did we stop "+target+"?");
      await read(f,"Did I fix "+target+" with Sam Fox and Lena Walsh?");
      tell(f,"other","I solved "+target+" by replacing the switch.",6);
      await read(f,q);
      f.remove("report");
      await read(f,q,"other");
      f.remove("other");
      await read(f,q);
    } finally {f.store.close();}
  }
});

test("intentions, attempts, other people's actions and withdrawn reports cannot become successful methods",async()=>{
  const f=companionFixture();
  try {
    const target="the whine in Uma's speaker";
    const done="The whine in Uma's speaker disappeared when I reconnected the cable.";
    const q="How did I fix "+target+"?";
    for (const [i,s] of [
      "I used a metal clip to fix "+target+".",
      "I used a metal clip to fix "+target+". It did not work.",
      "I planned to replace the cable, which fixed "+target+".",
      "I saw Terry replace the cable. That fixed "+target+".",
      "I fixed "+target+" by planning a repair.",
      "I fixed "+target+" by replacing the cable and nothing happened.",
      "By replacing the cable, I hoped to fix "+target+".",
      "Using my tape, Pia stopped "+target+".",
      "I fixed "+target+" with Sam Fox and Lena Walsh.",
      done.replace("I reconnected","my neighbor reconnected"),
      done.replace("I reconnected","I dreamed about"),
      done.replace("I reconnected","I ordered"),
      done.replace("disappeared","almost disappeared"),
      done+" I was wrong.",done+" It came back.",
    ].entries()) {
      tell(f,"decoy-"+i,s,2);
      await read(f,q);
    }
    tell(f,"done",done,8);
    await read(f,q,"done");
    f.remove("done");
    await read(f,q);
  } finally {f.store.close();}
});

test("a later denial must concern the same repair, speaker and method",async()=>{
  const f=companionFixture();
  try {
    const target="the wobble in Lin's green bike";
    const q="Did I fix "+target+" by replacing the pedals?";
    const denial="I never fixed "+target;
    tell(f,"early",denial+".",1);
    tell(f,"bike","The wobble in Lin’s green bicycle stopped when I tightened the stem.",3);
    tell(f,"someone","We never resolved "+target+".",4);
    tell(f,"different",denial+" by replacing the pedals.",5);
    tell(f,"other",denial.replace("green","orange")+".",6);
    f.seed("unsupported",at(7),denial+".",event,{companion_curation:false});
    await read(f,q,"bike");
    const refuted=tell(f,"withdrawn",denial+" by tightening the stem.",8);
    await read(f,q);
    await read(f,q,"bike",{valid_at:at(7)});
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE id=?",refuted.e.id);
    await read(f,q);
    f.remove("withdrawn");
    await read(f,q,"bike");
    tell(f,"correction","I was mistaken about "+target+". I never fixed it.",10);
    await read(f,q);
  } finally {f.store.close();}
});

test("repeated denials stay effective even if the same words were used before a repair",async()=>{
  const f=companionFixture();
  try {
    const target="the flicker on my desk lamp";
    const q="How did I fix "+target+"?";
    const no="I never fixed "+target+".";
    const yes="I tightened the bulb. That stopped "+target+".";
    tell(f,"early",no,1);
    tell(f,"first",yes,2);
    tell(f,"also",yes,3);
    await read(f,q,"first");
    const late=tell(f,"late",no,4);
    await read(f,q);
    await read(f,q,"first",{valid_at:at(3,18)});
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE id=?",late.e.id);
    tell(f,"tie",yes,4);
    await read(f,q);
    f.seed("copy",at(5),yes,event,{evidence_root_ids:["also"]});
    f.seed("unapproved",at(5),yes,event,{companion_curation:false});
    await read(f,q);
    tell(f,"again",yes,6);
    await read(f,q,"again");
    f.remove("again");
    await read(f,q);
    f.remove("late");
    await read(f,q,"first");
  } finally {f.store.close();}
});

test("a plan and a completed repair need the same speaker and item before the reader can see them",async()=>{
  const f=companionFixture();
  try {
    const q="How did I repair my old camera?";
    const plan="I hoped to repair my old camera by changing the film.";
    let calls=0;
    const disabled=f.memory.reader;
    for (const enabled of [false,true]) {
      f.memory.reader=enabled ? {enabled:()=>true,score:async()=>{calls++;return undefined}} : disabled;
      const start=calls;
      let revision=0;
      const eventId=enabled ? "on" : "off";
      for(const report of [
        plan,"I was supposed to repair my old camera this week.",
        "I never got to repair my old camera by replacing the lever.",
        plan+" I repaired my new camera by cleaning the lens.",
        plan.slice(0,-1)+", but I fixed my old camera case with some thread.",
        plan+" Sofia repaired my old camera by replacing the lever.",
        "I did not repair my old camera. I repaired my printer by replacing a roller.",
        "I used glue to repair my old camera. That did not work.",
      ]) {
        tell(f,eventId,report,2,++revision);
        await read(f,q);
      }
      expect(calls).toBe(start);
      for (const report of [
        plan+" I finally repaired my old camera by adjusting the lever.",
        plan.slice(0,-1)+", but I fixed it by cleaning the lens.",
        "I used glue to repair my old camera. It worked.",
      ]) {
        tell(f,eventId,report,3,++revision);
        const p=await read(f,q,eventId);
        expect(p.agent_context).toContain(JSON.stringify(report));
      }
      f.remove(eventId,++revision);
    }
    expect(calls).toBeGreaterThan(0);
  } finally {f.store.close();}
});
