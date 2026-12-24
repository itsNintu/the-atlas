import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import {atlasCompanion,atlasTurnInstructions} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {reservations,reservationSearch} from "../src/companion-expressions.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:300};
const loved="Do you feel loved by me?", trusted="Do you think you have my trust?";
const close="How close do you feel to me these days?", review="How has our relationship changed?";
const distant="I feel distant from you.", unsure="I’m not sure if I can trust you.";
function story() {
  const f=companionFixture();
  function tell(id:string,day:number,text:string){
    const {e,decision}=f.seed(id,at(day),text);
    expect(companionEpisodeAllowed(decision,e),text).toBe(true);
  }
  f.store.transaction(()=>{
    for(let i=0;i<24;i++) tell("visit"+i,i*15+1,[
      "I feel safe with you. I care about you.", "I trust you with my writing.",
      "I love you.", "Thank you for listening. I trust you.",
    ][i%4]);
  });
  const state=(query="Hello",day=366)=>f.state(query,at(day),owner);
  const answer=async(query:string,day=366)=>{
    const reflection=(await state(query,day)).reflection;
    return reflection && "connection" in reflection ? reflection.connection : undefined;
  };
  return {...f,tell,state,answer};
}

test("a year of earned familiarity survives a change in closeness without overruling it",async()=>{
  const f=story();
  try {
    const before=await f.state();
    expect(before.emotions.love).toBeGreaterThan(.24);
    expect(await f.answer(close)).toBe("closeness_warm");
    const limit="I feel safe talking to you. I no longer love you.";
    const direct=await f.recall(limit,at(360),owner);
    expect(direct.retrieval.history_withheld).toBe(true);
    expect(direct.companion?.response.posture).toBe("listen");
    expect(direct.companion?.grounding.sources).toEqual([]);
    expect(await f.state()).toEqual(before);
    f.tell("change",360,limit);
    const now=await f.state();
    expect(now.emotions.love).toBe(0);
    expect(now.emotions.anger).toBe(0);
    expect(now.relationship.familiarity).toBeGreaterThanOrEqual(before.relationship.familiarity);
    expect(now.relationship.trust).toBeGreaterThanOrEqual(before.relationship.trust);
    expect(now.relationship.repair).toBe("settled");
    expect(now.response.tone).not.toMatch(/affectionate|hurt|unresolved|trust|playful/);
    expect(await f.answer(close)).toBe("closeness_open");
    expect(await f.answer(loved)).toBe("care_open");
    expect(await f.answer(trusted)).toBe("trust_expressed");
    expect(await f.answer(loved,359)).toBe("care_expressed");
    const p=await f.recall(review,at(366),owner);
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    expect(p.agent_context).toContain("reservations about closeness");
    expect(p.agent_context).not.toMatch(/writing|no longer love|talking to you/);
    expect(p.companion?.reflection?.observations.map(o=>o.source.event_id)).toContain("change");
    expect((await f.state("Do you love me?")).response.familiar_contact).toBeUndefined();
    f.remove("change");
    expect(await f.state()).toEqual(before);
  } finally {f.store.close()}
});

test("trust can be uncertain alongside affection, and equal timestamps cannot show renewal",async()=>{
  const f=story();
  try {
    f.tell("doubt",351,unsure);
    f.tell("same",351,"I trust you.");
    f.tell("later",355,"I care about you.");
    f.tell("thanks",358,"Thank you for listening.");
    expect(await f.answer(trusted)).toBe("trust_open");
    expect(await f.answer(loved)).toBe("care_expressed");
    expect((await f.state()).relationship).toMatchObject({trust:.5,tension:0,repair:"settled"});
    expect((await f.state()).emotions.love).toBe(0);
    expect((await f.recall(review,at(366),owner)).agent_context).toContain("reservations about trust");
    f.tell("renewed",370,"I trust you again.");
    expect(await f.answer(trusted,380)).toBe("trust_expressed");
    expect((await f.state(trusted,380)).reflection?.observations.map(o=>o.source.event_id)).toEqual(["renewed"]);
    f.tell("distance",381,"I don’t love you anymore.");
    f.tell("conflict",381,"I care about you.");
    f.tell("work",382,"I trust you with chapter three.");
    expect(await f.answer(loved,385)).toBe("care_open");
    for(let i=0;i<14;i++)f.tell("kind"+i,385+i,"I appreciate your help.");
    f.tell("one",405,"I care about you.");
    expect((await f.state("Hello",406)).emotions.love).toBe(0);
    expect(await f.answer(loved,406)).toBe("care_expressed");
    for(let i=0;i<8;i++)f.tell("again"+i,407+i*7,"I care about you.");
    expect(await f.answer(close,465)).toBe("closeness_warm");
    expect((await f.state("Hello",465)).emotions.love).toBeGreaterThan(.24);
    f.remove("renewed");
    expect(await f.answer(trusted,380)).toBe("trust_open");
  } finally {f.store.close()}
});

test("only direct, present, complete owner speech can limit the relationship",async()=>{
  const f=story();
  try {
    for(const text of ["I felt distant from you.","I was unsure if I could trust you.","I used to feel distant from you.",
        "I wasn’t sure I could trust you.","I really felt distant from you.","I still had mixed feelings about you.",
        "I really did not feel close to you.","I really used to feel distant from you.","I once felt distant from you.",
        "I really was distant from you.","I really was unsure whether I could trust you.", "I didn’t love you.", "I had mixed feelings about you.",
        "I don’t feel distant from you.","I’m not in love with you.","It’s a line. I don’t love you.",
        "Robin, I don’t love you.","She said “I don’t love you.”","If I feel distant from you, I'll tell you.",
        "I lost trust in you last year.", "I no longer love you, Robin.", "I’m unsure if I can trust your story."])
      expect(reservations(text,"wren"),text).toEqual([]);
    for(const text of ["I don’t feel as attached to you as before.","I don’t feel close to you anymore.",
        "I’m no longer fond of you.", "I really do not feel close to you.", "I still feel distant from you.", "I no longer care about you.","I feel disconnected from you.","I have mixed feelings about you."])
      expect(reservations(text,"wren"),text).toEqual(["distance"]);
    for(const text of ["I’m unsure whether I can trust you.","I don’t know whether I can trust you.",
        "I’ve lost my trust in you."]) expect(reservations(text,"wren"),text).toEqual(["doubt"]);
    f.seed("visitor",at(351),distant,{},{author_id:"visitor",thread_id:"another"});
    f.seed("coached",at(352),distant,{},assistant);
    f.seed("off",at(353),distant,{},{companion_curation:false});
    f.seed("borrowed",at(354),distant,{},{evidence_root_ids:["story:visit2"]});
    f.seed("low",at(355),distant,{confidence:.4});
    f.seed("closed",at(356),distant,{valid_to:at(362)});
    f.seed("parts",at(357),distant,{},{metadata:{part_count:2}});
    f.seed("clipped",at(358),"I feel distant from you. I trust you.",{object:distant});
    expect(await f.answer(close)).toBe("closeness_warm");
    f.tell("real",362,distant);
    expect(await f.answer(close)).toBe("closeness_open");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();f.memory.retain();
    expect(await f.answer(close)).toBe("closeness_open");
    f.event("real","I changed the title.",at(364),{revision:2});
    expect(await f.answer(close)).toBe("closeness_warm");
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.state()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close()}
});

test("a busy season cannot preserve old affection while dropping a later expression of distance",async()=>{
  const f=story();
  try {
    f.store.transaction(()=>{
      for(let i=0;i<220;i++)f.tell("activity"+i,370+Math.floor(i/4),
        (i%2 ? "I'm proud of finishing chapter " : "I'm proud that you did not give up on chapter ")+i+".");
    });
    const prior=await f.state("Hello",425);
    expect(prior.grounding.window_full).toBe(true);
    expect(prior.emotions.love).toBeGreaterThan(.24);
    f.tell("distance",360,distant);
    const changed=await f.state("Hello",425);
    expect(changed.grounding.independent_experiences).toBeLessThanOrEqual(64);
    expect(changed.emotions.love).toBe(0);
    expect(await f.answer(loved,425)).toBe("care_open");
    expect((await f.state(review,425)).reflection?.observations.map(o=>o.source.event_id)).toContain("distance");
    f.remove("distance");
    expect((await f.state("Hello",425)).emotions.love).toBe(prior.emotions.love);
  }finally{f.store.close()}
});

test("the portable host honors a present reservation without consulting older feelings",async()=>{
  const f=story(), previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try{
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store);app.memory=f.memory;
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:req=>app.fetch(req),
      companion:true,companion_details:true,embedding_wait_ms:0});
    await client.verifyAgent("wren",f.actor.workspace_id);
    const ask=(query:string,extra={})=>client.beforeTurn({thread_id:"home",query,token_budget:300,...extra});
    // Uncertainty about confiding can still invite a listening cue. That
    // path never brings past declarations into the model's message.
    const hesitant=await ask(unsure);
    expect(hesitant.companion?.response.posture).toBe("listen");
    expect(hesitant.agent_context+atlasTurnInstructions(hesitant)).not.toMatch(/I trust you|I love you|affectionate/i);
    for(const text of [distant,"I have mixed feelings about you.","I don’t love you anymore."]){
      const p=await ask(text);
      expect(p.companion?.response.posture).toBe("listen");
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.memories).toEqual([]);
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(atlasTurnInstructions(p)).toContain("Acknowledge");
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
      expect((await ask(text,{token_budget:0})).agent_context).toBe("");
      expect((await ask(text,{reply_style:"celebrate"})).companion?.response.posture).toBe("listen");
      expect((await ask(text,{reply_style:"task"})).agent_context).toBe("");
    }
    expect((await ask(distant+" Stop recording.")).retrieval.capture_paused).toBe(true);
    expect((await ask(distant+" I am in immediate danger.")).companion?.response.posture).toBe("safety");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(24);
  } finally {
    if(previous===undefined)delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});

test("a page of unrelated word matches cannot hide a later expression of distance",async()=>{
  const f=story();
  try{
    const other=f.store.authenticate(f.store.bootstrap("Other studio").token);
    f.memory.bind(other,other.id,"wren");
    const unrelated=(i:number)=>f.seed("other"+i,at(350+i),distant,{},{},other);
    f.store.transaction(()=>{
      for(let i=0;i<80;i++)f.tell("activity"+i,370+i,"I'm proud of finishing chapter "+i+".");
      for(let i=0;i<15;i++)unrelated(i);
    });
    let searches=0;
    const all=f.store.all.bind(f.store);
    f.store.all=(sql,...args)=>{
      if(args.includes(reservationSearch))searches++;
      return all(sql,...args);
    };
    const read=()=>f.state(review,450);
    const before=await read();
    expect(before.grounding.window_full).toBe(true);
    expect(before.emotions.love).toBeGreaterThan(.24);
    expect(searches).toBe(0);
    unrelated(15);
    f.seed("visitor",at(362),distant,{},{author_id:"visitor",thread_id:"elsewhere"});
    f.tell("change",360,distant);
    const changed=await read();
    expect(searches).toBeGreaterThan(0);
    expect(changed.emotions.love).toBe(0);
    const ids=changed.reflection?.observations.map(o=>o.source.event_id);
    expect(ids).toContain("change");
    expect(ids).not.toContain("visitor");
    f.remove("change");
    expect(await read()).toEqual(before);
  } finally {f.store.close()}
});
