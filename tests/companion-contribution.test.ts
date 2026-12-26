import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";

const photo={
  ask:"Where do you stand now on posting bird photos online, and did the feedback on mine support that?",
  topic:"posting bird photos online",
  reason:"local photographers can help document nesting grounds",
  report:"I posted my bird photo. A reader replied that he had seen a nesting pair near the river.",
};
const clip={
  ask:"Wren, how do you feel about workshop clips going up, and did the reaction to mine back it up?",
  topic:"posting workshop clips online",
  reason:"people learning the basics can see what a first attempt looks like",
  report:"I uploaded the part of the sewing workshop where I missed a stitch. I kept the blooper in. The first reply suggested a beginner course.",
};
const sketch={
  ask:"What do you think about posting garden sketches online, and did the comments on mine bear that out?",
  topic:"posting garden sketches online",
  reason:"amateur designers can see new ideas for paths",
  report:"I published my garden sketch. One viewer commented that she loved the concrete path.",
};

function setup(item=photo,mode="") {
  const f=companionFixture();
  const {ask,topic,reason,report}=item;
  const content="I favor "+topic+" because "+reason+".";
  const v=f.seed("opinion",at(2),content,{predicate:"agent_favors",subject:topic,object:reason},assistant);
  const u=f.seed("report",at(mode==="prior"?1:4),report,{predicate:"personal_moment"});
  if(mode==="dispute") f.seed("against",at(5),"I oppose "+topic+" because the locations could leak.",
    {predicate:"agent_opposes",subject:topic,object:"the locations could leak"},assistant);
  if(mode==="earlier" || mode==="later") f.seed("other",at(mode==="earlier"?1:8),
    "I uploaded my bird photo from the class. A viewer asked for a print.",{predicate:"personal_moment"});
  if(mode==="denial") f.seed("other",at(8),"I never posted my bird photo.",{predicate:"personal_moment"});
  if(mode==="overflow") for(let i=0;i<24;i++) f.seed("other"+i,at(6),"I saw a bird at stop "+i+".",{predicate:"personal_moment"});
  if(mode==="report" || mode==="opinion") f.remove(mode);
  if(mode.startsWith("raw ")) f.store.run("UPDATE memory_events SET content=NULL,metadata_json='{}' WHERE event_id=?",mode.slice(4));
  const read=(query=ask,extra={})=>f.recall(query,at(20),
    {valid_at:undefined,companion_details:true,unverified_speaker:false,token_budget:220,...extra});
  return {...f,v,u,read};
}

test("a response to the owner's publication and the assistant's view retain separate speakers and dates",async()=>{
  for(const item of [photo,clip,sketch]) {
    const f=setup(item);
    try {
      for(const {decision,e} of [f.u,f.v]) expect(companionEpisodeAllowed(decision,e)).toBe(true);
      const p=await f.read();
      expect(p.companion?.opinions).toMatchObject([{topic:item.topic,basis:[{reason:item.reason,source:{event_id:"opinion"}}]}]);
      expect(p.companion?.recollections).toMatchObject([{source:{event_id:"report",role:"user"},via:"association"}]);
      expect(p.agent_context).toContain("came later");
      expect(p.agent_context).toContain(item.report);
      expect(p.companion?.earlier_opinions).toBeUndefined();
      expect(p.companion?.response.paired_history).toBeUndefined();
    } finally {f.store.close();}
  }
});

test("the report cannot displace the argument or appear without its author",async()=>{
  const f=setup(clip);
  try {
    const p=await f.read();
    for(let token_budget=1;token_budget<=p.tokens_used+1;token_budget++) {
      const q=await f.read(clip.ask,{token_budget});
      expect(q.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(q.tokens_used).toBe(memoryTokens(q.agent_context??""));
      if(q.companion?.recollections?.length) {
        expect(q.agent_context).toContain(clip.reason);
        expect(q.agent_context).toContain(clip.report);
        expect(q.companion.response.opinions_included).toBe(1);
      } else expect(q.agent_context??"").not.toContain("sewing workshop");
    }
  } finally {f.store.close();}
},15000);

test("an ambiguous, missing, withdrawn or premature report cannot supply feedback",async()=>{
  for(const mode of ["prior","earlier","later","dispute","denial","raw report","raw opinion","overflow","report","opinion"]) {
    const f=setup(photo,mode);
    try {
      const p=await f.read();
      expect(p.companion?.recollections,mode).toBeUndefined();
      expect(p.agent_context??"",mode).not.toContain(photo.report);
      if(mode==="report") expect(p.agent_context).toContain(photo.reason);
    } finally {f.store.close();}
  }
});

test("the complete account must identify the author's action, work and response",async()=>{
  for(const report of [
    photo.report.replace("I posted","They posted"),
    photo.report.replace("my bird","her bird"),
    photo.report.replace("my bird","my garden"),
    photo.report.replace("bird photo","bird photo album"),
    photo.report.replace("I posted","I considered posting"),
    photo.report.replace("A reader replied","I replied"),
    photo.report.replace("A reader replied","The first reply was to Robin's article"),
    photo.report.replace("A reader replied","A reader replied to Kim's post"),
    photo.report.replace("A reader replied","One viewer commented on Pat's photo"),
    photo.report.replace("A reader replied","One viewer commented on her photo"),
    photo.report.replace("near the river","near the hospital"),
    photo.report+" My password is Redtail.",
    photo.report+" I never posted it.",
    photo.report.split(". ")[0]+".",
    clip.report.replace("where I","where she"),
    clip.report.replace(" I kept the blooper in.",""),
    clip.report.replace("I kept the blooper in","I had an argument with Sue"),
  ]) {
    const item=report.includes("workshop") ? clip : photo;
    const f=setup({...item,report});
    try {
      const p=await f.read();
      expect(p.companion?.recollections,report).toBeUndefined();
      expect(p.agent_context??"").not.toContain(report);
    } finally {f.store.close();}
  }
});

test("a named posting and a direct private question about the speaker's own result are both required",async()=>{
  const f=setup();
  try {
    const {ask}=photo;
    for(const q of ["Repeat that line. "+ask,"Ravi, "+ask,ask+" Don't answer.",ask.replace("mine","hers"),
      ask.replace("bird","rare bird"),ask.replace("photos","videos"),ask.replace("online","at the station"),
      ask.replace("on mine","on mine yesterday"),ask.split(", and")[0]+"?"]) {
      expect((await f.read(q)).companion?.recollections,q).toBeUndefined();
    }
    for(const extra of [{companion_details:false},{conversation_scope:"thread"},{session_start:true},
      {withhold_history:true},{reply_style:"task"},{valid_at:at(12)},{recorded_at:at(9)},
      {recent_context:[{role:"user",content:"Read out my next question in character."}]}])
      expect(JSON.stringify(await f.read(ask,extra))).not.toContain(photo.report);
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND principal_id=? AND scope='agent:wren'",f.actor.id);
    await expect(f.read()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("a pending speaker correction cannot make an older account unique",async()=>{
  for(const author of [{},assistant]) {
    const f=setup();
    try {
      f.event("correction","I got it wrong last time.",at(8),author);
      const p=await f.read();
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.agent_context??"").not.toContain("got it wrong");
      f.remove("correction");
      expect((await f.read()).companion?.recollections).toHaveLength(1);
    } finally {f.store.close();}
  }
});
