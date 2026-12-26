import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {resetDerivedBrain} from "../src/derived-reset.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

type Story=ReturnType<typeof companionFixture>;
const owner={thread_id:"today",unverified_speaker:false,companion_details:true,token_budget:140};
const first="I am fascinated by the patterns in the mural at Merrow.";
const second="I wonder why the bells at Merrow ring.";
const question="I wonder how clouds form.";
const marvel="I'm amazed by the way starlings move.";
const read=(f:Story,q=question,extra={},day=21)=>f.recall(q,at(day),{...owner,...extra});
const guidance=(p:Awaited<ReturnType<typeof read>>)=>atlasTurnInstructions(p as AtlasPacket);
function say(f:Story,id:string,day:number,line:string,options={},claim={}) {
  const {decision,e}=f.seed(id,at(day),line,claim,options);
  expect(companionEpisodeAllowed(decision,e),line).toBe(true);
  f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
}
function grow(f:Story) {
  say(f,"mural",2,first);
  say(f,"bells",10,second);
}

test("acquired curiosity can suggest a single example or comparison without reviving earlier topics",async()=>{
  const f=companionFixture();
  try {
    const before=await read(f);
    grow(f);
    for (const [q,word] of [[question,"example"],[marvel,"comparison"]]) {
      const p=await read(f,q),c=p.companion!;
      expect(c.response.posture).toBe("explore");
      expect(c.character.curiosity).toBeGreaterThan(before.companion!.character.curiosity+0.04);
      expect(c.response.curiosity_sources).toEqual(c.grounding.sources);
      expect(c.response.curiosity_sources?.map(s=>s.event_id)).toEqual(["mural","bells"]);
      expect(guidance(p)).toContain(word);
      expect(p.agent_context).toContain(word);
      expect(guidance(p)+p.agent_context).not.toMatch(/Merrow|mural|bells|2026/);
      expect(c.recollections).toBeUndefined();
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(guidance(await read(f,q,{token_budget:p.tokens_used}))).toBe(guidance(p));
      for (const token_budget of [1,p.tokens_used-1]) {
        const lean=await read(f,q,{token_budget});
        expect(lean.companion!.response.curiosity_sources).toBeUndefined();
        expect(guidance(lean)).toBe("");
        expect(lean.agent_context).not.toContain(word);
      }
    }
    for (const other of [await read(f,question,{},10),await read(f,question,{},1200),
        await read(f,question,{recorded_at:at(-200)})])
      expect(other.companion!.response.curiosity_sources).toBeUndefined();
    f.event("bells","I was remembering a song.",at(18),{revision:2});
    expect((await read(f)).companion!.response.curiosity_sources).toBeUndefined();
    say(f,"rain",17,"I'm in awe of the sound of rain.");
    expect((await read(f)).companion!.response.curiosity_sources?.map(s=>s.event_id)).toEqual(["mural","rain"]);
    f.remove("rain");
    expect((await read(f)).agent_context).toBe(before.agent_context);
    say(f,"haze",18,"I wonder why the haze glows.");
    expect(guidance(await read(f))).not.toBe("");
    resetDerivedBrain(f.store,"RESET_DERIVED_BRAIN");
    expect((await read(f)).agent_context).toBe(before.agent_context);
    expect(guidance(await read(f))).toBe("");
  } finally { f.store.close(); }
});

test("one short encounter, a repeat, a borrowed root or an assistant cannot supply a second observation",async()=>{
  for (const variant of ["single","same","echo","paraphrase","short","assistant","low","borrowed","task","expired","crowded","revision"]) {
    const f=companionFixture();
    try {
      say(f,"mural",2,first);
      if (variant==="revision") say(f,"bells",4,"I was sad.");
      if (variant!=="single") say(f,"bells",variant==="same"?2:10,variant==="echo"?first:
        variant==="paraphrase"?"I'm curious about the pattern in a mural.":
        variant==="task"?"I wonder how to make the bell ring.":second,
        variant==="assistant"?assistant:variant==="borrowed"?{evidence_root_ids:["story:mural"]}:
          variant==="revision"?{revision:2}:variant==="short"?{occurred_at:at(3,11)}:{},
        variant==="low"?{confidence:0.4}:variant==="expired"?{valid_to:at(19)}:{});
      if (variant==="crowded") {
        for(let i=0;i<65;i++) say(f,"earlier"+i,i-70,"I'm excited about a trip.");
        expect((await read(f)).companion!.grounding.window_full).toBe(true);
      }
      const p=await read(f);
      expect(p.companion!.response.curiosity_sources,variant).toBeUndefined();
      expect(guidance(p),variant).toBe("");
    } finally {f.store.close();}
  }
});

test("a boundary, private setting, recent hurt, competing preference or lost grant outranks exploration",async()=>{
  const f=companionFixture();
  try {
    grow(f);
    for(const options of [{session_start:true},{withhold_history:true},{reply_style:"task"},{reply_style:"listen"},
        {companion_details:false},{conversation_scope:"thread",thread_id:"home"},
        {unverified_speaker:true,conversation_scope:"thread",companion_details:false},
        {recent_context:[{role:"user",content:"Here's a line from my script."}]}]) {
      const p=await read(f,question,options);
      expect(p.companion?.response.curiosity_sources).toBeUndefined();
      expect(p.agent_context+guidance(p)).not.toContain("one familiar example");
    }
    for (const [i,line] of ["You broke my trust.","I'm grieving.","Please stop using pet names with me."].entries()) {
      const key="limit"+i;
      say(f,key,20,line,{},i===2?{predicate:"support_preference"}:{});
      expect((await read(f)).companion!.response.curiosity_sources,line).toBeUndefined();
      f.remove(key);
      expect(guidance(await read(f)),line).toContain("example");
    }
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(read(f)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally { f.store.close(); }
});

test("an observation cannot take over a concern, task, safety request or rehearsal",async()=>{
  const f=companionFixture(), blank=companionFixture();
  try {
    grow(f);
    for(const line of [
      "I wonder why the light on this socket glows.","I’m curious about the color of this pill.",
      "I wonder why a newborn changes color in cold water.",
      "I’m fascinated by how quickly an infection spreads through water.",
      "I'm curious about the color of tap water after a flood.",
      "I wonder why the river rises so fast during a flood.",
      "I wonder why the printer folds paper diagonally.",
      "I wonder how rent changes from season to season.",
      "I wonder how to color a paper flower.",
      "I wonder why he keeps changing his tone.","I wonder why our baby sleeps so much.",
      "I wonder why the fever rises at night.","I wonder why the skin changes color.",
      "I wonder why the computer freezes.","I wonder why the server runs slowly.",
      "I wonder how to tell the size of a file.","I’m curious about the pattern of these payments.",
      "I wonder if the stain will spread.","I’m amazed by how light this feels. Please just listen.",
      "I wonder why flowers open. Keep this private.","For the play I wonder why clouds form.",
      "“I'm fascinated by the way snowflakes form.”","I wonder how to make a wound stop bleeding.",
      "I wonder why I don't have any friends.","I wonder why he hit me.","I'm in immediate danger.",
    ]) {
      const p=await read(f,line), original=await read(blank,line);
      expect(p.companion?.response.curiosity_sources,line).toBeUndefined();
      expect(guidance(p),line).toBe(guidance(original));
      expect(p.agent_context,line).toBe(original.agent_context);
    }
  } finally {f.store.close();blank.store.close();}
});
