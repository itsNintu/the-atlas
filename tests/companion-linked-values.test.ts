import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {valueInvitation} from "../src/companion-topics.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const account="I brought a kaleidoscope to the attic. I traced a silver butterfly on the ceiling.";
const invitation="What did you see in what I did with a kaleidoscope?";
const topic="playful light", reason="a silver butterfly can transform a familiar room";
function addValue(f:ReturnType<typeof companionFixture>,key:string,day:number,
  subject=topic,object=reason,options={}) {
  return f.seed(key,at(day),"I value "+subject+" because "+object+".",
    {subject,predicate:"agent_values",object},{...assistant,...options});
}
const guidance=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

test("only an adjacent detail in the person's own account can identify a value",()=>{
  const fits=(line:string)=>valueInvitation(invitation,"wren",line)?.(topic,reason)??false;
  expect(fits(account)).toBe(true);
  const lead="I brought a kaleidoscope to the attic. ";
  for (const line of [
    "I heard her say “silver butterfly”.", "I never traced a silver butterfly.",
    "I found a silver coin and a butterfly.", "She traced a silver butterfly.",
    "I left in a hurry. I later bought a silver butterfly.", "I traced a silver butterfly?",
  ]) expect(fits(lead+line),line).toBe(false);
  expect(fits("I didn’t bring the kaleidoscope. I traced a silver butterfly.")).toBe(false);
});

test("a question about meaning links the person's story to a reason in the assistant's own voice",async()=>{
  const f=companionFixture();
  try {
    const user=f.seed("story",at(2),account,{predicate:"personal_moment"});
    const baseline=await f.state(invitation,at(8),owner);
    expect(baseline.principles).toEqual([]);
    const value=addValue(f,"voice",3);
    for (const ask of [invitation,"What did you like about my kaleidoscope?",
      "Why did my kaleidoscope matter to you?","What about my kaleidoscope mattered to you?"]) {
      const p=await f.recall(ask,at(8),owner);
      const s=p.companion!;
      expect(s.principles,ask).toMatchObject([{topic,reason,source:{role:"assistant",memory_id:value.id}}]);
      expect(s.recollections).toMatchObject([{source:{role:"user",memory_id:user.id}}]);
      expect(s.response).toMatchObject({posture:"independent_view",principles_included:1});
      expect(s.opinions).toEqual([]);
      expect(s.relationship).toEqual(baseline.relationship);
      expect(p.agent_context).toContain(JSON.stringify(account));
      expect(p.agent_context).toContain(JSON.stringify({topic,reason}));
      expect(guidance(p)).toContain("You heard about it");
      expect(guidance(p)).not.toContain(topic);
      for (const token_budget of [1,p.tokens_used-1,p.tokens_used]) {
        const q=await f.recall(ask,at(8),{...owner,token_budget});
        expect(q.tokens_used).toBe(memoryTokens(q.agent_context!));
        expect(q.tokens_used).toBeLessThanOrEqual(token_budget);
        expect(q.companion?.principles.length).toBe(Number(token_budget>=p.tokens_used));
        if (q.agent_context?.includes(reason)) expect(q.agent_context).toContain(account);
      }
    }
    for (const q of ["What did I do with a kaleidoscope?", "What did you see in my new kaleidoscope?",
      "Can you translate this? "+invitation,"My friend asked “"+invitation+"”",
      "I’m sharing my screen. "+invitation,"Leave personal details out. "+invitation]) {
      const p=await f.recall(q,at(8),owner);
      expect(p.companion?.principles,q).toEqual([]);
      expect(p.agent_context).not.toContain(reason);
    }
    for (const extra of [{companion_details:false},{unverified_speaker:undefined},
      {unverified_speaker:true,conversation_scope:"thread"},{conversation_scope:"thread",thread_id:"away"},
      {reply_style:"task"},{reply_style:"listen"},{reply_style:"let_go"}])
      expect((await f.state(invitation,at(8),{...owner,...extra})).principles).toEqual([]);
    addValue(f,"general",7,"autonomy","people need choice");
    const why="Why did my kaleidoscope matter to you?";
    const preferred=await f.recall(why,at(8),owner);
    expect(preferred.companion?.principles.map(v=>v.topic)).toEqual([topic]);
    const shorter=await f.state(why,at(8),{...owner,token_budget:preferred.tokens_used-1});
    expect(shorter.principles).toEqual([]);
    expect(shorter.recollections?.[0].source.event_id).toBe("story");
    f.remove("general");
    const before=new Date(Date.parse(f.store.one("SELECT recorded_from FROM memories WHERE id=?",value.id).recorded_from)-1);
    expect((await f.state(invitation,at(8),{...owner,recorded_at:before.toISOString()})).principles).toEqual([]);
    expect((await f.state(invitation,at(2),owner)).principles).toEqual([]);
    const object="it can soften a tired room";
    f.seed("correction",at(7),"I value "+topic+" because "+object+".",
      {subject:topic,predicate:"agent_values",object,change:{type:"correction",target_ids:[value.id]}},assistant);
    expect((await f.state(invitation,at(4),owner)).principles).toEqual([]);
    f.remove("correction");
    expect((await f.state(invitation,at(8),owner)).principles).toHaveLength(1);
    f.remove("story");
    expect((await f.state(invitation,at(8),owner)).principles).toEqual([]);
  } finally {f.store.close();}
});

test("a nearby theme, rival detail, unverified source or another conversation cannot fill a missing answer",async()=>{
  const f=companionFixture();
  try {
    const invitation="What did you appreciate about my accordion?";
    const story="I took my accordion to a festival. I played under the yellow paper lantern.";
    f.seed("song",at(2),story,{predicate:"personal_moment"});
    f.seed("other",at(2),"I visited the post office to send a parcel.",{predicate:"personal_moment"});
    const voice="a paper lantern can make a stage feel welcoming";
    addValue(f,"too_late",6,"warm colors",voice);
    addValue(f,"before",1,"light in the dark",voice);
    addValue(f,"separate",3,"intimate spaces",voice,{thread_id:"office"});
    addValue(f,"other_reply",3,"theatrical effects",voice,{causal_parent_ids:["story:other"]});
    addValue(f,"preconsent",3,"lamps",voice,{companion_curation:false});
    addValue(f,"partial",3,"warmth",voice,{metadata:{part_count:2,part_index:0}});
    addValue(f,"similar",3,"stage design","the blue paper lantern makes the stage easier to see");
    addValue(f,"scattered",3,"texture","paper wrapped around a lantern changes its color");
    const principles=async()=>(await f.state(invitation,at(12),owner)).principles;
    expect(await principles()).toEqual([]);
    addValue(f,"right",3,"soft lighting",voice,{causal_parent_ids:["story:song"]});
    expect(await principles()).toMatchObject([{source:{event_id:"right"}}]);
    addValue(f,"rival",3,"handmade decorations","a paper lantern can be made from scraps");
    expect(await principles()).toEqual([]);
    f.remove("rival");
    expect(await principles()).toMatchObject([{source:{event_id:"right"}}]);
    f.remove("right");
    expect(await principles()).toEqual([]);
  } finally {f.store.close();}
});

test("a direct question can invite a listening principle only with a current standing opening",async()=>{
  const f=companionFixture();
  try {
    const quiet="On a tough day I prefer quiet company before advice.";
    const statement="Today’s a rough day. Can we start as usual?";
    const ask=statement+" Does this make sense to you?";
    const motive="advice too soon can make people feel unheard";
    f.seed("quiet",at(2),quiet,{kind:"assertion",subject:"Alex",predicate:"prefers_support",object:"quiet company before advice"});
    addValue(f,"repair",3,"listening to motors","fixes should wait until every click has been heard");
    addValue(f,"music",3,"gentle melodies","music can make people feel less alone");
    addValue(f,"why",3,"listening first",motive);
    expect((await f.state(statement,at(8),owner)).principles).toEqual([]);
    const p=await f.recall(ask,at(8),owner);
    expect(p.companion?.response.preference).toMatchObject({source:{event_id:"quiet"},style:"listen"});
    expect(p.companion?.principles).toMatchObject([{source:{event_id:"why"},reason:motive}]);
    expect(p.agent_context).not.toContain(quiet);
    expect(guidance(p)).toContain("without giving advice");
    const short=await f.state(ask,at(8),{...owner,token_budget:p.tokens_used-1});
    expect(short.principles).toEqual([]);
    expect(short.response.posture).toBe("listen");
    const withdrawal="I withdraw my request for support on rough days.";
    f.seed("withdraw",at(6),withdrawal,{kind:"assertion",subject:"Alex",predicate:"takes_back",object:withdrawal,scope:"user:alex"});
    expect((await f.state(ask,at(8),owner)).principles).toEqual([]);
    f.remove("withdraw");
    expect((await f.state(ask,at(8),owner)).principles).toHaveLength(1);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(f.state(ask,at(8),owner)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});
