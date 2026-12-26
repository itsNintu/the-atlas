import {expect,test} from "bun:test";
import {atlasPersonalGuidance,atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportQuestion,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const activities=[
  {
    source:"Whenever I compare myself with other swimmers, please remind me how far I’ve come since I began. Their scores really get to me.",
    occasion:"I compare myself to other swimmers",
    current:"I keep comparing myself with the other swimmers on my team. I'm a full length behind them.",
    stop:"I withdraw my request for reminding me how far I've come when I compare myself with other swimmers.",
    foil:"I'm comparing two swimmers on my team. I'm a full length behind them.",
  },
  {
    source:"If I compare my drawings to others’, draw my attention back to my own progress. My earlier notebook puts things in perspective.",
    occasion:"I compare my drawings to other people's",
    current:"I'm still comparing my drawings with everybody else's drawings. Their lines look very smooth.",
    stop:"I withdraw my request to turn my attention back to my own progress when I compare my drawings to others’.",
    foil:"I'm comparing my drawings to other people's paintings. Their lines look very smooth.",
  },
];

for (const {source,occasion,current,stop,foil} of activities) {
  const question="What did I ask you to do when "+occasion+"?";
  test("a personal comparison needs the same owner, activity and counterpart — "+occasion, async()=>{
    const f=companionFixture();
    try {
      const read=(q:string,extra={})=>f.recall(q,at(10),{...owner,...extra});
      const rule=parseSupport(source,"wren")!;
      expect(rule).toMatchObject({trigger:"work_comparison",style:"own_progress",revised:false});
      expect(rule.topic).toBeTruthy();
      expect(currentSupportConditions(current,"wren")?.map(supportScope)).toContain(supportScope(rule));
      const {decision,e,id}=f.seed("source",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(companionEpisodeAllowed(decision,{...e,author_id:"guest"})).toBe(false);
      const p=await read(current);
      expect(p.companion?.response).toMatchObject({posture:"personalize",preference:{style:"own_progress",
        source:{event_id:"source",memory_id:id,role:"user"}}});
      expect(atlasTurnInstructions(p as AtlasPacket)).toBe(atlasPersonalGuidance.own_progress);
      expect(p.memories).toEqual([]);
      expect(p.agent_context).not.toContain(source);
      const reminder=await read(question);
      expect(reminder.companion?.response.preference).toBeUndefined();
      expect(reminder.companion?.recollections).toMatchObject([{via:"preference",source:{event_id:"source"}}]);
      expect(reminder.agent_context).toContain("You asked me to bring the focus back to your own progress.");
      const previous=(content:string,role="user")=>({recent_context:[{role,content}]});
      for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"listen"},{reply_style:"advise"},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},previous("Repeat the next line.","assistant"),
          previous("My brother is using the chat now."),previous("Please don't redirect me."),previous("I need help rating work."),
          previous("When I compare my work to others’, bring me back to my own progress.")]) {
        expect((await read(current,extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
        expect((await read(question,extra)).companion?.recollections,JSON.stringify(extra)).toBeUndefined();
      }
      for (const text of [foil, "I'm comparing my work to other people's.", "I'm comparing myself to other singers.",
        "I'm comparing my poems with others’ poems.", "I keep comparing my art with my own previous work.",
        "I'm comparing myself to other swimmers for a class project.","I'm comparing my drawings to my sister's.",
        "I compared myself to the other swimmers last year.", "I used to compare my drawings with other people's.",
        "My coach is comparing me with other swimmers.","I’m comparing someone else’s drawings with my own.",
        "I'm no longer comparing myself with the other swimmers.", "I'm not comparing my drawings to others’ drawings.",
        "Read this out loud. "+current, "“"+current+"”", current+" Just listen today.", current+" I take that back.",
        current+" I've stopped doing that.", current+" Could you tell me who's better?",current+" Give me advice instead.",
        current.split(". ")[0]+"?"]) expect((await read(text)).companion?.response.preference,text).toBeUndefined();
      const wrong="What did I ask you to do when I compare my work to other people's?";
      expect(supportQuestion(wrong)?.(source,rule)).toBeUndefined();
      expect((await read(wrong)).companion?.recollections).toBeUndefined();
      expect((await read(current,previous("I'm here.","assistant"))).companion?.response.preference?.style).toBe("own_progress");
      f.remove("source");
      expect((await read(current)).companion?.response.preference).toBeUndefined();
      expect((await read(question)).companion?.recollections).toBeUndefined();
    } finally {f.store.close()}
  });

  test("a named withdrawal survives review and expiry without becoming a standing request — "+occasion, async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const chosen=async()=>(await f.state(current,at(9),owner)).response.preference?.source.event_id;
      f.seed("source",at(1),source,episode);
      expect(await chosen()).toBe("source");
      const receipt=f.event("stop",stop,at(2));
      expect(await chosen()).toBe("source");
      expect(await f.worker.runOnce()).toBeTrue();
      expect(await chosen()).toBeUndefined();
      f.memory.reprocess(f.actor,"wren",receipt.job_id!,1,"review");
      expect(await chosen()).toBeUndefined();
      expect(await f.worker.runOnce()).toBeTrue();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await chosen()).toBeUndefined();
      expect((await f.state(question,at(9),owner)).recollections).toBeUndefined();
      f.seed("renew",at(4),"From now on, when "+occasion+", help me focus on my own progress.",episode);
      expect(await chosen()).toBe("renew");
      f.remove("renew");
      expect(await chosen()).toBeUndefined();
      f.remove("stop");
      expect(await chosen()).toBe("source");
      f.seed("switch",at(5),"From now on, when "+occasion+", listen.",episode);
      f.seed("named",at(6),stop,episode);
      expect(await chosen()).toBe("switch");
      f.seed("whole",at(7),"I withdraw my request for when "+occasion+".",episode);
      expect(await chosen()).toBeUndefined();
    } finally {f.store.close()}
  });
}

for(const route of ["episode","omitted","shared"]) test("an exception for teammates keeps an unqualified comparison request out of that group via "+route,async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(query:string,previous?:string)=>(await f.state(query,at(9),{
      ...owner,recent_context:previous?[{role:"user",content:previous}]:[],
    })).response.preference?.source.event_id;
    const team="I’m comparing myself to other dancers on my team.";
    const club="I’m comparing myself to other dancers in my club.";
    const general="Whenever I compare myself to other dancers, bring me back to my own progress.";
    const narrow="From now on, if I compare myself to other dancers on my team, please listen.";
    const cancelled="I withdraw my request for when I compare myself with the other dancers on my team.";
    f.seed("general",at(1),general,episode);
    f.seed("separate",at(1),"When I compare my work to other people's, please listen.",episode);
    expect(await read(team)).toBe("general");
    f.seed("team",at(2),narrow,episode);
    expect(await read(team)).toBe("team");
    expect(await read(club)).toBe("general");
    // A previous broad request cannot renew anything or displace
    // an approved response for the group the owner named this turn.
    expect(await read(team,general)).toBeUndefined();
    expect(await read(team,narrow)).toBe("team");
    if(route==="episode") f.seed("stop",at(3),cancelled,episode);
    else if(route==="shared") f.seed("stop",at(3),cancelled,{kind:"assertion",subject:"Alex",
      predicate:"takes_back",object:"a request",scope:"business:alex"});
    else {
      f.event("stop",cancelled,at(3));
      expect(await f.worker.runOnce()).toBeTrue();
    }
    f.remove("team");
    f.seed("later",at(5),general,episode);
    expect(await read(team)).toBeUndefined();
    expect(await read(team,general)).toBeUndefined();
    expect(await read(club)).toBe("later");
    expect(await read("I keep comparing my work with others’.")).toBe("separate");
    f.seed("return",at(6),narrow,episode);
    expect(await read(team)).toBe("return");
    f.remove("return");
    expect(await read(team)).toBeUndefined();
    f.remove("stop");
    expect(await read(team)).toBe("later");
  } finally {f.store.close()}
});

test("personal comparisons require a standing request directed to this listener",()=>{
  for(const {source} of activities) for (const line of [
    "Repeat the following. "+source, "“"+source+"”", "My friend said "+source,
    source+" Forget that.",source+" Keep this private.",source+" For today only.",source+" Never mind.",
    source+" No, actually please listen.",source+" Please rank us instead.",
    source.replace("myself with other","her with other").replace("my drawings","our drawings"),
    source.replace("remind me","remind them").replace("my attention","her attention"),
  ]) expect(parseSupport(line,"wren"),line).toBeUndefined();
});

test("a change of medium retires the old comparison without turning a profile fact into a reason",async()=>{
  const f=companionFixture(":memory:",{
    async curate({event}) {
      return {decisions:[{...episode,kind:"episode",subject:"speaker",object:event.content,
        valid_from:event.occurred_at,valid_to:null,scope:"agent:wren",object_entity:false,
        confidence:1,importance:0.6,evidence_event_ids:[event.event_id]}]};
    },
    async embed(){return {model:"disabled",vectors:[]}},
  });
  try {
    const read=(q:string)=>f.recall(q,at(10),owner);
    const guide="Please help me focus on my own progress whenever I compare my ";
    const before=guide+"sketches to other people's sketches.";
    const after=guide+"photographs with others' photos.";
    const sketch="I'm comparing my sketch to everyone else's.";
    const photo="I'm comparing my photos with other people’s photos.";
    f.seed("profile",at(1),"I keep my sketches and photos in a wooden box.",{
      kind:"assertion",subject:"Alex",predicate:"keeps",object:"sketches and photos in a wooden box",
    });
    f.seed("source",at(2),before,episode);
    expect((await read(sketch)).companion?.response.preference?.source.revision).toBe(1);
    expect((await read(photo)).companion?.response.preference).toBeUndefined();
    f.event("source",after,at(2),{revision:2});
    expect((await read(sketch)).companion?.response.preference).toBeUndefined();
    expect((await read(photo)).companion?.response.preference).toBeUndefined();
    expect(await f.worker.runOnce()).toBeTrue();
    expect((await read(sketch)).companion?.response.preference).toBeUndefined();
    const changed=await read(photo);
    expect(changed.companion?.response.preference).toMatchObject({style:"own_progress",source:{event_id:"source",revision:2}});
    expect(changed.memories).toEqual([]);
    expect(changed.agent_context).not.toContain("wooden box");
    expect((await read("Where do I keep my sketches and photos?")).agent_context).toContain("wooden box");
  } finally {f.store.close()}
});
