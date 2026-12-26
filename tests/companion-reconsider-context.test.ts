import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import {memoryTokens} from "../src/memory.ts";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const user=(content:string)=>({role:"user",content});
const reply=(content:string)=>({role:"assistant",content});
const title="night ferries";
const concern="the crews lack funds for broken motors", benefit="island residents can work late";
const titleOnly=user("About night ferries.");
const opening=user("About night ferries. A sponsor offered to pay for every damaged motor for a season.");
const restatement=reply("So for that season the club could cover repairs.");
const recent=[opening,restatement];
const challenge="Would that change your mind?";
const instructions=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);
const statement="I oppose night ferries because "+concern+".";
const claim={subject:title,predicate:"agent_opposes",object:concern};
function story() {
  const f=companionFixture();
  const basis=f.seed("cost",at(2),statement,claim,assistant);
  f.seed("user",at(3),"I prefer night ferries because of the moonlight.",
    {kind:"assertion",subject:"Alex",predicate:"prefers",object:title});
  f.seed("other",at(4),"I favor morning ferries because the port is quiet.",
    {subject:"morning ferries",predicate:"agent_favors",object:"the port is quiet"},assistant);
  const read=(recent_context:unknown=recent,query=challenge,options={})=>
    f.recall(query,at(12),{...owner,recent_context,...options});
  return {...f,basis,read};
}

test("a direct topic survives a conditional restatement without importing a premise or the user's view",async()=>{
  const f=story();
  try {
    for(const recent_context of [
      recent,[titleOnly,reply("Okay.")],[user("Regarding night ferries."),reply("Tell me more.")],
      [user("What do you think about night ferries?"),reply("Sure.")],
      [user("Let's get back to night ferries."),reply("Go on.")],
    ]) {
      const p=await f.read(recent_context);
      expect(p.companion?.opinions).toMatchObject([{topic:title,view:"oppose",
        basis:[{reason:concern,source:{role:"assistant",event_id:"cost"}}]}]);
      expect(p.companion?.response.reconsider).toBe("premise");
      expect(p.retrieval).toMatchObject({context_messages_used:2,semantic_status:"not_requested"});
      expect(p.memories).toEqual([]);
      expect(p.agent_context).not.toMatch(/sponsor|season|club|moonlight|port/);
      expect(instructions(p)).not.toMatch(/ferries|motor|season/);
    }
    // A named question or a newer, explicitly named stance supersedes the
    // first subject, but the recent reply cannot supply a fabricated reason.
    const direct=await f.read(recent,"Would this change your view of morning ferries?");
    const last=await f.read([opening,reply("I oppose morning ferries because I get seasick.")]);
    for(const p of [direct,last]){
      expect(p.companion?.opinions).toMatchObject([{topic:"morning ferries",view:"favor"}]);
      expect(p.agent_context).not.toMatch(/broken motors|seasick/);
    }
    expect(direct.retrieval.context_messages_used).toBe(0);
    expect(last.retrieval.context_messages_used).toBe(1);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(3);
    f.remove("cost");
    const gap=await f.read();
    expect(gap.companion?.opinions).toEqual([]);
    expect(gap.companion?.response.reconsider).toBeUndefined();
    expect(gap.agent_context).not.toMatch(/sponsor|motors|moonlight|port|erased/);
    expect(instructions(gap)).toContain("fresh judgment");
  } finally {f.store.close();}
});

test("a relevant offer may leave the actual objection untouched",async()=>{
  const f=story();
  try {
    const reason="the fog is dangerous";
    f.seed("fog",at(9),"I oppose night ferries because "+reason+".",{...claim,object:reason},assistant);
    const p=await f.read();
    expect(p.companion?.opinions).toMatchObject([{view:"oppose",basis:[{reason,source:{event_id:"fog"}}]}]);
    expect(p.companion?.response.reconsider).toBe("premise");
    expect(p.agent_context).not.toMatch(/sponsor|motor|cover repairs/);
  } finally {f.store.close();}
});

test("a change of topic, borrowed voice or incomplete pair cannot revive an earlier title",async()=>{
  const f=story();
  try {
    const ok=reply("Okay.");
    for (const recent_context of [
      [],[titleOnly],[ok],[ok,titleOnly],[titleOnly,user("Okay.")],[reply(titleOnly.content),ok],
      [{...titleOnly,role:"tool"},ok],[titleOnly,{...ok,role:"inter_agent"}],[titleOnly,{...ok,author_id:"agent:rook"}],
      [{...titleOnly,author_id:"mcp:user:unknown"},ok],[{...titleOnly,type:"delivery_notice"},ok],
      [titleOnly,{...ok,metadata:{boundary:"generated_notification",notification_source:"completion"}}],
      [titleOnly,reply("[completion] done")],[titleOnly,reply("Okay. Now let's discuss the bridge.")],
      [user("About night ferries. The board is discussing museum fares."),ok],
      [user("About night ferries. A family offered to pay for school meals for a season."),restatement],
      [opening,ok],
      [opening,reply("So for that season the club could offer free transport.")],
      [opening,reply("So for that month the club could cover repairs.")],
      [opening,reply("So for that season a new group could cover repairs.")],
      [titleOnly,reply("What about morning ferries?")],[titleOnly,reply("“Okay.”")],
      [user("About night ferries or morning ferries."),ok],[user("About those."),ok],
      [user("I said “About night ferries.”"),ok],[user("About night ferries. Let's talk about morning ferries."),ok],
      [user("In my play, "+titleOnly.content),ok],[user("Mira, about night ferries."),ok],
      [user(" ".repeat(610)+titleOnly.content),ok],[titleOnly,reply(" ".repeat(610)+ok.content)],
    ]) expect((await f.read(recent_context)).companion?.opinions,JSON.stringify(recent_context)).toEqual([]);
    for (const q of ["Would she change your mind?","Would cheaper flights change your mind?",
      "Would that change your mind about night ferries in winter?", "Would that change your view of evening ferries?",
      "Translate that. "+challenge, "Mira, "+challenge, "I’m on speakerphone. "+challenge])
      expect((await f.read(recent,q)).companion?.opinions,q).toEqual([]);
    for (const options of [{withhold_history:true},{companion_details:false},{session_start:true},{reply_style:"task"},
      {reply_style:"listen"},{thread_id:"guest",unverified_speaker:true,conversation_scope:"thread"},
      {thread_id:"other",conversation_scope:"thread"},{valid_at:at(1)},{recorded_at:at(1)}])
      expect((await f.read(recent,challenge,options)).companion?.opinions,JSON.stringify(options)).toEqual([]);
    for (const token_budget of [0,1,16,38,55,70,100,220]){
      const p=await f.read(recent,challenge,{token_budget});
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context??""));
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(p.companion?.response.reconsider).toBe(p.agent_context?.includes(concern)?"premise":undefined);
    }
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND principal_id=? AND scope='agent:wren'",f.actor.id);
    await expect(f.read()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("a short challenge needs a detail in a displayed reason and keeps all available sides",async()=>{
  const f=story();
  const context=[user("I’ve been looking into the night ferries."),reply("What did you learn?")];
  const ask="I’ve found a volunteer who can fix broken motors. Still undecided?";
  try {
    f.seed("benefit",at(6),"I favor night ferries because "+benefit+".",
      {subject:title,predicate:"agent_favors",object:benefit},assistant);
    const next=()=>f.read(context,ask);
    const p=await next();
    expect(p.companion?.opinions).toMatchObject([{view:"mixed",basis:[{reason:benefit},{reason:concern}]}]);
    expect(p.companion?.response.reconsider).toBe("premise");
    expect(p.agent_context).not.toContain("volunteer");
    for(const q of ["I found a bicycle repair shop. Still undecided?", "A motor was replaced. Still on the fence?",
      "I found a volunteer who can fix broken motors. Is Jo still undecided?",
      "I changed my mind about broken motors. Is she still on the fence?"])
      expect((await f.read(context,q)).companion?.opinions,q).toEqual([]);
    f.seed("newer",at(9),"I oppose night ferries because the fog is dangerous.",
      {...claim,object:"the fog is dangerous"},assistant);
    // A reason that lost the one-per-side selection cannot establish
    // the link for the reason that actually won it.
    expect((await next()).companion?.opinions).toEqual([]);
    f.remove("newer");
    expect((await next()).companion?.opinions[0].view).toBe("mixed");
    f.remove("cost");
    expect((await next()).companion?.opinions).toEqual([]);
  } finally {f.store.close();}
});

test("a question on a previous concern requires its stated detail and the actual change edge",async()=>{
  const context=[user("Back to night ferries for a moment."),reply("Sure.")];
  const ask="Weren’t you worried about the crews? What changed?";
  for(const type of ["state_change","correction","retraction"] as const) {
    const f=story();
    try {
      const gap=await f.read(context,ask);
      expect(gap.companion?.opinions).toEqual([]);
      const fresh=f.seed("current",at(7),"I favor night ferries because "+benefit+".",{
        subject:title,predicate:"agent_favors",object:benefit,change:{type,target_ids:[f.basis.id]}},assistant);
      const p=await f.read(context,ask);
      if (type!=="state_change"){
        expect(p.companion?.opinions).toEqual([]);
        expect(p.companion?.earlier_opinions).toBeUndefined();
        continue;
      }
      expect(p.companion?.earlier_opinions).toMatchObject([{reason:concern,source:{event_id:"cost"},
        replaced_by:{memory_id:fresh.id}}]);
      expect(p.companion?.opinions).toMatchObject([{topic:title,view:"favor",basis:[{reason:benefit}]}]);
      expect(p.retrieval.context_messages_used).toBe(2);
      expect(p.companion?.response.reconsider).toBeUndefined();
      for (const subject of ["the port","the island residents","the crews in winter"])
        expect((await f.read(context,ask.replace("the crews",subject))).companion?.opinions).toEqual([]);
      f.remove("cost");
      const forgotten=await f.read(context,ask);
      expect(forgotten.companion?.opinions).toEqual([]);
      expect(JSON.stringify(forgotten)).not.toContain(concern);
    } finally {f.store.close();}
  }
});

test("two role labels cannot turn a borrowed or scripted record into the assistant's reason",async()=>{
  const f=companionFixture();
  try {
    for (const [i,source] of [{},{...assistant,author_id:"agent:other"},{...assistant,companion_curation:false},
      {role:"inter_agent",author_id:"agent:wren"}].entries())
      f.seed("other-"+i,at(i+1),statement,claim,source);
    f.seed("script",at(5),"In the play, "+statement,claim,assistant);
    const p=await f.recall(challenge,at(10),{...owner,recent_context:recent});
    expect(p.companion?.opinions).toEqual([]);
    expect(p.agent_context).not.toContain(concern);
  } finally {f.store.close();}
});

test("MCP preserves a missing turn or mismatched author as a veto before dropping metadata",async()=>{
  const f=story();
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store); app.memory=f.memory;
    const read=async(recent_context:unknown[])=>{
      const request=new Request("http://localhost/mcp",{method:"POST",headers:{
        "Content-Type":"application/json", Accept:"application/json, text/event-stream",
        "X-Atlas-Companion":"true","X-Atlas-Companion-Details":"true","X-Atlas-Result":"host-v1",
        Authorization:"Bearer "+f.owner.token},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",
          params:{name:"recall",arguments:{query:challenge,thread_id:"home",embedding_wait_ms:0,recent_context}}})});
      const body=await (await app.fetch(request)).json() as {result:{structuredContent:AtlasPacket}};
      return body.result.structuredContent;
    };
    expect((await read(recent)).agent_context).toContain(concern);
    for (const context of [
      [{...opening,author_id:"mcp:user:unknown"},restatement],[opening,{...restatement,author_id:"agent:other"}],
      [user("What do you think of night ferries?"),reply("[completion] done")],
      [{...opening,type:"tool_output"},reply(statement)],
    ]) expect((await read(context)).companion?.opinions).toEqual([]);
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});
