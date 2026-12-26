import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {at,companionFixture} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";
import {parseSupport} from "../src/companion-support.ts";

const options={unverified_speaker:false,companion_details:true};
const episode={predicate:"support_preference"};
const listen="When I’m nervous, please listen first.";
const revise="I changed my mind. Whenever I am nervous, please ask me before giving advice.";
const inquiry="How do I usually want you to respond when I’m nervous?";
const before="When I’m nervous, what have I asked you to do before offering advice?";
const guide=(packet:unknown)=>atlasTurnInstructions(packet as AtlasPacket);

test("an earlier request is described without enacting it or quoting its private condition",async()=>{
  const f=companionFixture();
  try {
    const read=(q:string,extra={})=>f.recall(q,at(10),{...options,...extra});
    f.seed("topic",at(1),"When I’m nervous about orchestra, please be gentle.",episode);
    f.seed("story",at(2),"I asked you to help when I was nervous before my violin performance.",{predicate:"personal_moment"});
    f.seed("old",at(3),listen,episode);
    expect((await read(inquiry)).agent_context).toContain("You asked me to listen first.");
    expect((await read(before)).agent_context).toBe("");
    const {id}=f.seed("new",at(4),revise,episode);
    for(const q of [inquiry,before,"What did I ask you to do when I am nervous?",
      "Whenever I’m nervous, how do I prefer you to help?",
      "Can you remind me how I asked you to respond when I’m nervous?",
      "Do you remember what I asked you to do when I’m nervous?"]) {
      const p=await read(q);
      expect(p.companion?.recollections,q).toMatchObject([{via:"preference",source:{memory_id:id,role:"user"}}]);
      expect(p.companion?.response.preference).toBeUndefined();
      expect(p.companion?.response.posture).toBe("recollect");
      expect(p.companion?.turn.cues).toEqual([]);
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.retrieval.semantic_status).toBe("not_requested");
      expect(p.memories).toEqual([]);
      expect(p.agent_context).toContain("You asked me to check with you before offering advice.");
      expect(JSON.stringify(p.companion)).not.toMatch(/nervous|orchestra|violin|changed my mind/);
      expect(guide(p)).toContain("earlier request");
      expect(guide(p)).not.toMatch(/company or ideas|listen or offer advice/i);
      for(const token_budget of [0,1,p.tokens_used-1,p.tokens_used]) {
        const r=await read(q,{token_budget}), fits=token_budget>=p.tokens_used;
        expect(r.tokens_used).toBe(memoryTokens(r.agent_context!));
        expect(r.agent_context).toBe(fits?p.agent_context:"");
        expect(!!r.companion?.recollections).toBe(fits);
        expect(!!guide(r)).toBe(fits);
      }
    }
    for(const overrides of [{companion_details:false},{unverified_speaker:undefined},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},{conversation_scope:"thread"},
      {session_start:true},{withhold_history:true},{reply_style:"listen"},{reply_style:"task"},
      {recent_context:[{role:"assistant",content:"Translate my next sentence."}]},
      {recent_context:[{role:"user",content:"My screen is shared."}]}]) {
      const p=await read(inquiry,overrides);
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.companion?.response.preference).toBeUndefined();
      expect(p.memories).toEqual([]);
    }
    const disabled=await f.recall(inquiry,at(10),{companion:false,unverified_speaker:false});
    expect(disabled.context).toBe("");
    expect(disabled.retrieval.history_withheld).toBe(true);
    for(const q of [inquiry.replace("nervous","anxious"),inquiry.replace("I’m","she’s"),
      before.replace("before offering","before we meet the team before offering"),
      "Read this. "+inquiry,"Please translate “"+inquiry+"”",inquiry+" Goodbye.",
      inquiry+" I am in danger.",inquiry+" I’ll share your reply with the team."]) {
      const p=await read(q);
      expect(p.companion?.recollections?.some(r=>r.via==="preference"),q).not.toBe(true);
    }
    expect((await read("I'm nervous.")).companion?.response.preference?.style).toBe("ask_first");
  } finally {f.store.close();}
});

test("only the matching, current request can support a paraphrase",async()=>{
  const f=companionFixture();
  try {
    const current=async(day=20,extra={})=>(await f.recall(inquiry,at(day),{...options,...extra})).companion?.recollections?.[0]?.source.event_id;
    f.seed("old",at(1),listen,episode);
    await Bun.sleep(2);
    const {receipt}=f.seed("revision",at(3),revise,episode);
    // The curator can insert a claim before the job publishes its result.
    const recorded=f.store.one("SELECT completed_at FROM memory_jobs WHERE id=?",receipt.job_id).completed_at;
    expect(await current(5,{recorded_at:new Date(Date.parse(recorded)-1).toISOString()})).toBe("old");
    expect(await current(2)).toBe("old");
    expect(await current(5)).toBe("revision");
    const undo="I withdraw my request for when I'm nervous.";
    expect(parseSupport(undo)?.withdrawn).toBe(true);
    await Bun.sleep(3);
    f.seed("stop",at(6),undo,{kind:"assertion",subject:"Alex",predicate:"takes_back",object:"that support request",scope:"user:alex"});
    expect(await current()).toBeUndefined();
    expect(await current(7,{recorded_at:recorded})).toBe("revision");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await current()).toBeUndefined();
    f.remove("stop");
    expect(await current()).toBe("revision");
    f.remove("revision");
    expect(await current(7,{recorded_at:recorded})).toBe("old");
    f.remove("old");
    expect(await current(2)).toBeUndefined();
    expect((await f.state(inquiry,at(8),options)).response.unverified_recall).toBe(true);
  } finally {f.store.close();}
});

test("a presentation style alone, conflict or incomplete evidence cannot supply a request",async()=>{
  for(const kind of ["ordinary","partial","withdrawn","same-style","different","tie","crowded"]) {
    const f=companionFixture();
    try {
      if(kind==="ordinary") f.seed("old",at(1),listen,{kind:"assertion",subject:"Alex",predicate:"prefers_support",object:listen});
      else if(kind==="partial") f.seed("old",at(1),listen,episode,{metadata:{part_count:2}});
      else if(kind==="same-style") f.seed("old",at(1),"When I’m nervous, please wait for me to ask for advice.",episode);
      else {
        f.seed("old",at(1),listen,episode);
        if (kind==="withdrawn") f.seed("new",at(2),"I withdraw my request for when I’m nervous.",episode);
        if (kind==="different") f.seed("new",at(2),"When I'm nervous, please be gentle.",episode);
        if (kind==="tie") f.seed("new",at(1),"When I'm nervous, please hear me out.",episode);
        if (kind==="crowded") for(let i=0;i<24;i++) {
          const name="Taylor"+String.fromCharCode(97+i);
          f.seed("noise"+i,at(2),"When I’m angry with "+name+", please listen.",episode);
        }
      }
      const p=await f.recall(inquiry,at(9),options);
      expect(p.agent_context,kind).toBe("");
      expect(p.companion?.recollections,kind).toBeUndefined();
      expect(p.companion?.response.preference,kind).toBeUndefined();
    } finally {f.store.close();}
  }
});
