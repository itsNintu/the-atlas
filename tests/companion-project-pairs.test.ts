import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {progressReport,resuming} from "../src/companion-progress.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const checkpoint="I finished sanding my oak frame.";
const step="I still need to fit the glass in the oak frame.";
const question="Where did we leave off with my oak frame, and what was the next step?";
const owner={unverified_speaker:false,companion_details:true,token_budget:200};
type Studio=ReturnType<typeof companionFixture>;
function tell(f:Studio,id:string,day:number,content:string,options={}) {
  const {e,decision}=f.seed(id,at(day),content,{predicate:"personal_moment"},options);
  f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
  expect(companionEpisodeAllowed(decision,e),content).toBeTrue();
  return e;
}

async function ask(f:Studio,ids:string[],q=question,options={}) {
  const p=await f.recall(q,at(15),{...owner,...options});
  const packed=p.agent_context??p.context;
  expect(p.tokens_used).toBe(memoryTokens(packed));
  expect(p.tokens_used).toBeLessThanOrEqual(p.token_budget);
  expect(p.companion?.recollections?.map(x=>x.source.event_id)??[],q).toEqual(ids);
  if(ids.length) {
    expect(p.companion?.recollections?.every(x=>x.via==="progress" && x.source.role==="user")).toBeTrue();
    expect(atlasTurnInstructions(p as AtlasPacket)).toContain("You mentioned");
  } else {
    expect(packed).not.toContain(checkpoint);
    expect(packed).not.toContain(step);
  }
  return p;
}

test("two independently dated reports of one project fit together or neither is supplied",async()=>{
  const f=companionFixture();
  try {
    tell(f,"first",1,checkpoint);
    tell(f,"news",3,"I saw an otter by the railway bridge.");
    tell(f,"later",5,step,{thread_id:"workshop"});
    const ids=["first","later"];
    const p=await ask(f,ids);
    expect(p.agent_context).toContain(checkpoint);
    expect(p.agent_context).toContain(step);
    expect(p.agent_context).not.toContain("otter");
    expect(p.companion?.recollections?.map(x=>x.source.occurred_at)).toEqual([at(1),at(5)]);
    const budget=p.tokens_used;
    await ask(f,ids,question,{token_budget:budget});
    for(const token_budget of [budget-1,1,0]) {
      const packet=await ask(f,[],question,{token_budget});
      expect(packet.agent_context??"").toBe("");
    }
    await ask(f,ids,"What did I get done and what was next on the oak frame?");
    await ask(f,["later"],"What did I say was left to do on the oak frame?");
    for(const settings of [
      {withhold_history:true},{companion_details:false},{conversation_scope:"thread"},
      {conversation_scope:"thread",unverified_speaker:true,thread_id:"guest"},
      {reply_style:"task"},{valid_at:at(2)},{valid_at:at(50)},
    ]) await ask(f,[],question,settings);
    f.event("new","I did it!",at(8),{thread_id:"workshop"});
    await ask(f,[]);
    f.remove("new");
    await ask(f,ids);
    tell(f,"finished",10,"I fitted the glass and finished the frame.");
    await ask(f,[]);
    await ask(f,ids,question,{valid_at:at(9)});
    f.remove("finished");
    f.remove("first");
    const once=await ask(f,[]);
    expect(JSON.stringify(once)).not.toContain('"event_id":"first"');
    await ask(f,["later"],"What was left on the oak frame?");
  } finally {f.store.close();}
});

test("a missing or partial event cannot acquire a second citation or resurrect a finished plan",async()=>{
  const f=companionFixture();
  try {
    const earlier=tell(f,"first",1,checkpoint);
    tell(f,"later",4,step);
    const ids=["first","later"];
    const expire=(id:string,metadata:string|null)=>f.store.run("UPDATE memory_events SET content=NULL,metadata_json=? WHERE id=?",metadata,id);
    expire(earlier.id,null);
    await ask(f,[]);
    expire(earlier.id,'{"atlas_complete_episode":1}');
    await ask(f,ids);
    const first="I saw a flock of geese flying overhead.";
    const long=first+" Tall clouds drifted north.".repeat(80)+" The oak frame is finished.";
    const {e,decision}=f.seed("end",at(6),long,{predicate:"reported",object:first});
    f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
    expect(f.store.one("SELECT excerpt FROM memory_supports WHERE event_pk=?",e.id).excerpt).not.toContain("frame");
    const empty=await ask(f,[]);
    expect(JSON.stringify(empty)).not.toContain("geese");
    expire(e.id,null);
    await ask(f,[]);
    f.remove("end");
    await ask(f,ids);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read'",f.actor.id);
    await expect(f.recall(question,at(10),owner)).rejects.toThrow();
  } finally {f.store.close();}
});

test("current speaker can name the project after a neutral clarification, without treating recent turns as sources",async()=>{
  const f=companionFixture();
  try {
    const opener="Where did we leave off?";
    const first=await ask(f,[],opener);
    expect(atlasTurnInstructions(first as AtlasPacket)).toContain("Which project");
    tell(f,"first",2,checkpoint);
    tell(f,"later",3,step);
    const user={role:"user",content:opener};
    const reply={role:"assistant",content:"I’m not sure where we stopped. Which project did you have in mind?"};
    const current="I meant my oak frame.";
    for(const content of [reply.content,"Which project?", "Which one were you working on?"])
      await ask(f,["first","later"],current,{recent_context:[user,{role:"assistant",content}]});
    for(const recent_context of [
      [reply,user],[user],[reply],[user,{role:"assistant",content:"Do you mean the oak frame?"}],
      [{role:"user",content:"We are rehearsing a scene."},reply],[user,{role:"assistant",content:"Which project? I remember the glass."}],
      [{role:"user",content:"What did you make?"},reply],
    ]) await ask(f,[],current,{recent_context});
    f.remove("later");
    await ask(f,[],current,{recent_context:[user,reply]});
    await ask(f,[],"The glass.",{recent_context:[{role:"user",content:step},reply]});
  } finally {f.store.close();}
});

test("a shared material or noun cannot establish which work the speaker means",async()=>{
  const f=companionFixture();
  try {
    tell(f,"first",1,checkpoint);
    tell(f,"later",2,step);
    tell(f,"different",3,"I finished the oak stool.");
    await ask(f,["first","later"]);
    tell(f,"other",5,"I'm building a cherry frame. I still need to polish the edges.");
    await ask(f,[],"Where did we leave off with the frame?");
    await ask(f,["first","later"]);
    await ask(f,["other"],"How far along am I with the cherry frame?");
    tell(f,"end",6,"I finished the cherry frame.");
    await ask(f,["first","later"]);
    await ask(f,[],"How far along am I with the cherry frame?");
    tell(f,"unclear",7,"I finished the oak one.");
    await ask(f,[]);
    f.remove("unclear");
    tell(f,"global",8,"I decided to abandon all my projects.");
    await ask(f,[]);
  } finally {f.store.close();}
});

test("an activity report need not contain a next step, permission or confirmation of completion",()=>{
  for(const line of ["My wooden chair is only halfway done.","I'm mending my blue scarf.",
      "Working on the cover design for my illustrated book.", "I'm polishing the desk, but the top isn't smooth.",
      "Still making my wooden tray.","Painting my ceramic mug—adding swirls with a brush."]) {
    expect(progressReport(line,{kind:"activity"}),line).toBeTrue();
    expect(progressReport(line,{kind:"next"}),line).toBeFalse();
  }
  for(const line of ["Still making my wooden tray was the highlight of my week.","I'm working on my confidence.",
      "I’m not painting my desk.", "I used to be halfway through my book.", "I’ve got a feeling I’ll stop trying to fix everything by next week.",
      "My life is halfway over.", "I finished the chair, and gave up on it.", "I still need to make an appointment.",
      "My friend is making my wooden tray.","I am painting a picture in the game."])
    expect(progressReport(line,{kind:"activity"}),line).toBeFalse();
  for(const q of ["Where did we stop for coffee?","What should I do next with my novel?",
      "What did my friend finish on the mural?", "What's next on my calendar?", "What is the next step on my mural?"])
    expect(resuming(q,"wren"),q).toBeUndefined();
});
