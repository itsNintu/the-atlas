import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";

const trial={
  ask:"You had doubts before we tested the copper lamps. What did we find that changed your mind?",
  topic:"lighting the shelter after dark",
  earlier:"visitors need more light but the copper lamps may overheat",
  report:"We tested the copper lamps. The heat sensors stayed cool during the overnight run.",
  later:"the heat sensors stayed cool during the overnight run",
};
const offer={
  ask:"Did that offer from the rowing team change your mind? What were you unsure about before?",
  topic:"opening the pool on Sundays",
  earlier:"swimmers want more sessions but the gates need a guard",
  report:"I got an offer from the rowing team. Two members will guard the gates after practice on Sundays.",
  later:"the rowing team can guard the gates after practice on Sundays",
};
const options={valid_at:undefined,companion_details:true,unverified_speaker:false,token_budget:220};
function setup(example=trial,mode="") {
  const f=companionFixture();
  const subject=example.topic;
  const first=mode==="other topic"?"inspecting the roof":subject;
  const prior=mode==="other concern"?"the fees may be too high":example.earlier;
  const report=mode==="other actor"?example.report.replace("We tested","They tested"):example.report;
  const reason=mode==="different result"?"the queue moved very quickly":example.later;
  const a=f.seed("first",at(1),"I am undecided about "+first+" because "+prior+".",
    {predicate:"agent_undecided",object:prior,subject:first},assistant);
  const b=f.seed("trial",at(4),report,{predicate:"personal_moment"});
  if(mode==="aside") f.seed("aside",at(4,13),"I went for a walk.",{predicate:"personal_moment"});
  const c=f.seed("next",at(mode==="late"?7:5),"I favor "+subject+" because "+reason+".",
    {predicate:"agent_favors",object:reason,subject,...(mode==="unlinked"?{}:{
      change:{type:mode==="correction"?"correction" as const:"state_change" as const,target_ids:[a.id]}})},assistant);
  if(mode==="ambiguous") f.seed("other",at(6),report+" I carried a notebook.",{predicate:"personal_moment"});
  if(mode==="disputed") f.seed("other",at(6),"I oppose "+subject+" because we lack funds.",
    {predicate:"agent_opposes",object:"we lack funds",subject},assistant);
  return {...f,examples:[a,b,c],read:(query=example.ask,extra={})=>f.recall(query,at(20),{...options,...extra})};
}

for(const item of [trial,offer])
  test("direct evidence of the transition and report for "+item.topic,async()=>{
    const f=setup(item);
    try {
      for(const {decision,e} of f.examples) expect(companionEpisodeAllowed(decision,e)).toBe(true);
      const p=await f.read();
      expect(p.companion?.earlier_opinions).toMatchObject([{reason:item.earlier,side:"open",source:{event_id:"first"},replaced_by:{event_id:"next"}}]);
      expect(p.companion?.opinions).toMatchObject([{topic:item.topic,related:true,basis:[{reason:item.later,source:{event_id:"next"}}]}]);
      expect(p.companion?.recollections).toMatchObject([{source:{event_id:"trial",role:"user"}}]);
      expect(p.companion?.response.paired_history).toBeUndefined();
      expect(p.agent_context).toContain("Avoid assuming");
      expect(p.agent_context).toContain(item.report);
      for(let token_budget=1;token_budget<=p.tokens_used+1;token_budget++) {
        const q=await f.read(item.ask,{token_budget});
        expect(q.tokens_used).toBeLessThanOrEqual(token_budget);
        expect(q.tokens_used).toBe(memoryTokens(q.agent_context??""));
        if(q.companion?.opinions.length){
          expect(q.agent_context).toContain(item.report);
          expect(q.agent_context).toContain(item.earlier);
          expect(q.agent_context).toContain(item.later);
        } else expect(q.companion?.earlier_opinions).toBeUndefined();
      }
    } finally {f.store.close();}
  },15000);

test("time alone cannot join statements, correct a title or settle an ambiguous trial",async()=>{
  for(const mode of ["unlinked","late","aside","other topic","other concern","other actor","different result",
    "disputed","ambiguous","correction","first","next","trial","raw first","raw trial","raw next"]) {
    const f=setup(trial,mode);
    try {
      if(["first","next","trial"].includes(mode)) f.remove(mode);
      if(mode.startsWith("raw ")) f.store.run("UPDATE memory_events SET content=NULL,metadata_json='{}' WHERE event_id=?",mode.slice(4));
      const p=await f.read();
      expect(p.companion?.earlier_opinions,mode).toBeUndefined();
      expect(p.companion?.opinions,mode).toEqual([]);
      expect(p.agent_context,mode).not.toContain(trial.earlier);
    } finally {f.store.close();}
  }
});

test("a comparison needs a private direct invitation about the complete event",async()=>{
  const f=setup();
  try {
    const {ask}=trial;
    for(const q of ["Say this next. "+ask,"Repeat this line. "+ask,"Ravi, "+ask,
      ask.replace("copper","iron"),ask.replace("we tested","I tested"),ask.replace("we tested","they tested"),
      ask.replace("lamps","lamps on Monday"),ask.replace("we find","they find"),ask+" Don't answer."]) {
      expect((await f.read(q)).companion?.earlier_opinions,q).toBeUndefined();
    }
    for(const extra of [{companion_details:false},{conversation_scope:"thread"},
      {conversation_scope:"thread",unverified_speaker:true,companion_details:false},{session_start:true},
      {withhold_history:true},{reply_style:"task"},{valid_at:at(8)},{recorded_at:at(9)},
      {recent_context:[{role:"user",content:"Read out my next question as a character."}]}]) {
      expect(JSON.stringify(await f.read(ask,extra))).not.toContain(trial.earlier);
    }
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND principal_id=? AND scope='agent:wren'",f.actor.id);
    await expect(f.read()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("a question about the assistant's present thoughts remains a check-in",async()=>{
  const f=setup();
  try {
    const p=await f.read("What's on your mind?");
    expect(p.companion?.turn.intent).toBe("connect");
    expect(p.companion?.opinions).toEqual([]);
    expect(p.companion?.earlier_opinions).toBeUndefined();
  } finally {f.store.close();}
});

test("a second event, a different owner, an attributed offer or a later denial cannot authorize a change",async()=>{
  const {ask}=trial;
  for(const report of [
    trial.report.replace("lamps.","lamps switch."),
    trial.report.replace("tested","never tested"),
    trial.report.replace("tested","imagined we tested"),
    trial.report+" I was wrong.",
    trial.report+" I made it up.",
    trial.report+" I made up the copper lamps.",
    trial.report+" I made it up about the copper lamps.",
    trial.report+" My password is copper.",
    trial.report+" I took Sam to the museum.",
    offer.report.replace("team.","team manager."),
    offer.report.replace("team.","club."),
    offer.report.replace("I got","They got"),
  ]) {
    const item=report.includes("offer")?offer:trial;
    const f=setup({...item,report});
    try {
      for(const token_budget of [125,220]){
        const p=await f.read(item.ask,{token_budget});
        expect(p.companion?.earlier_opinions,report).toBeUndefined();
        expect(p.companion?.recollections,report).toBeUndefined();
        expect(p.agent_context).not.toContain(report);
      }
    } finally {f.store.close();}
  }
  const f=setup();
  try {
    expect((await f.read(ask.replace("the copper","my copper"))).companion?.earlier_opinions).toBeUndefined();
    f.seed("denial",at(8),"I was wrong. We never tested the copper lamps.",{predicate:"personal_moment"});
    expect((await f.read()).companion?.earlier_opinions).toBeUndefined();
  } finally {f.store.close();}
});

test("the unnamed subject and both reasons must be safe to include",async()=>{
  for(const item of [
    {...trial,topic:"access to the clinic"},
    {...trial,earlier:trial.earlier+" in the hospital"},
    {...trial,later:trial.later+" in the hospital"},
  ]) {
    const f=setup(item);
    try {
      const p=await f.read();
      expect(p.companion?.opinions).toEqual([]);
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.companion?.earlier_opinions).toBeUndefined();
    } finally {f.store.close();}
  }
});

test("the account can use different words for the sender or number without dropping either detail",async()=>{
  const examples=[
    {...trial, ask:"You were on the fence before we tried a second tunnel. What did we discover that convinced you?",
      earlier:"another path would help but switching between tunnels could be slow",
      report:"Jan and I tried switching between two tunnels. A trolley made the transfer easy.",
      later:"the trolley made the transfer easy",topic:"opening the north passage"},
    {...offer,ask:"Did the offer from the pottery class convince you? What was your concern previously?",
      report:"We received an offer from the pottery club. Two members will guard the gates on Sundays after their class ends.",
      later:"the pottery club can guard the gates on Sundays"}
  ];
  for(const item of examples){
    const f=setup(item);
    try {
      expect((await f.read()).companion?.earlier_opinions,item.ask).toHaveLength(1);
      const changed=item.ask.replace("pottery class","pottery team").replace("second","third");
      expect((await f.read(changed)).companion?.earlier_opinions).toBeUndefined();
    } finally {f.store.close();}
  }
});

test("first and edited pending statements cannot settle a disagreement",async()=>{
  for(const item of [trial,offer]) for(const author of [{},assistant]) for(const revision of [1,2]) {
    const f=setup(item);
    try {
      if(revision===2) {
        if(author===assistant) f.seed("correction",at(8),"I favor north ramps because the path is short.",
          {predicate:"agent_favors",subject:"north ramps",object:"the path is short"},assistant);
        else f.seed("correction",at(8),"I made a meal.",{predicate:"personal_moment"});
      }
      const settled=await f.read();
      const denial=author===assistant ? "I am still unsure." : item===trial
        ? "We never tested the copper lamps." : "There was no offer.";
      f.event("correction","I got it wrong last time. "+denial,at(8),{...author,revision});
      const p=await f.read();
      expect(p.companion?.opinions).toEqual([]);
      expect(p.companion?.earlier_opinions).toBeUndefined();
      expect(p.agent_context??"").not.toContain("got it wrong");
      expect(JSON.stringify(p)).not.toContain(denial);
      expect(JSON.stringify(p)).not.toContain(item.earlier);
      expect(JSON.stringify(p)).not.toContain(item.later);
      let firstBudget=0;
      if(item===trial && author!==assistant && revision===1) {
        expect(p.companion?.recollections).toMatchObject([{source:{event_id:"trial"}}]);
        expect(p.agent_context).toContain("unverified");
        for(let token_budget=125;token_budget<=settled.tokens_used;token_budget++) {
          const q=await f.read(item.ask,{token_budget});
          expect(q.companion?.opinions).toEqual([]);
          expect(q.companion?.earlier_opinions).toBeUndefined();
          if(q.companion?.recollections?.length) {
            firstBudget=token_budget;
            break;
          }
        }
        expect(firstBudget).toBeGreaterThan(0);
      } else expect(p.companion?.recollections).toBeUndefined();
      f.remove("correction",revision+1);
      if(firstBudget) expect((await f.read(item.ask,{token_budget:firstBudget})).agent_context).toContain(item.report);
      expect((await f.read()).companion?.earlier_opinions).toHaveLength(1);
    } finally {f.store.close();}
  }
});
