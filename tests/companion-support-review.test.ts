import {expect,test} from "bun:test";
import {atlasCompanion,atlasTurnInstructions} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {parseSupport,supportMatch} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const direct={predicate:"support_preference"};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",
  object:"a prior request",scope:"business:alex"};
const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const omitted={...offline,async curate(){return {decisions:[]}}};
const reviews=[
  ["Whenever I run an opening line for a thriller by you, give me your honest opinion.","candid",[
    "This is my opening line for a thriller. “The vines had reached the roof.” What do you think?",
    'Here is my opening line for a thriller: "Leave the blue door locked." How does it sound?',
    "What do you think of my opening line for a thriller?",
  ],[
    "Here's his opening line for a thriller. “Keep walking.” What do you think?",
    "Here is my opening line for a comedy. “Hello there!” What do you think?",
    "Here's my closing line for a thriller. “Lights out.” What do you think?",
    "Here's my opening line for a thriller. “How does it sound?”",
    "Here's my opening line for a thriller. “  ” What do you think?",
    "Here's my opening line for a thriller. “Leave quickly.” What do you think of my ending?",
    "Here is my opening line for a thriller. “Say yes.” “Say no.” How does it sound?",
    "Here is my opening line for a thriller. “Don't stop.\" What do you think?",
    "What do you think of my opening line for a thriller by Dan?",
    "I need a new opening line for a thriller. What would you suggest?",
  ]],
  ["When I ask whether one of my taglines works, please give it to me straight.","candid",[
    "Does my tagline for a florist work? I wrote “A garden at your feet.”",
    'Does my tagline work? I drafted "Step into the light".',
    "Does my tagline work?",
    "Please review my tagline.",
  ],[
    "Does her tagline work? I came up with “Stay curious.”",
    "Does my tagline work? My brother wrote “Stay curious.”",
    "Does my tagline work? I copied “Stay curious.”",
    "Does my tagline work?\nI wrote “Stay curious.”",
    "Does my tagline for his shop work? I came up with “Stay curious.”",
    "What do you think of this tagline by a florist?",
    "Can you translate my tagline for a florist?",
  ]],
  ["Each time I bring you a proposal for our rowing team, question my assumptions.","challenge",[
    "Here is my proposal for our rowing team. We should practice earlier on Tuesdays.",
    "Here's my proposal for our rowing team. We could meet on weekends",
    "Could you review my proposal for our rowing team?",
    "What do you think of my proposal for our rowing team?",
  ],[
    "What do you think of my rowing team?",
    "What do you think of my proposal for our rowing club?",
    "Here is my proposal for our rowing team. My friend says we should practice earlier.",
    "Here is my proposal for our rowing team. We already tried starting earlier.",
    "Here is my idea for our rowing team. We should practice on Saturdays.",
    "Here is our proposal for our rowing team. We could practice twice a week.",
    "I joined our rowing team. How could we pay for a coach?",
    "Here is my proposal for our rowing team. We should practice earlier. I changed my mind.",
  ]],
  ["Whenever I pitch a way to cut costs at my bakery, challenge my reasoning. I could use another pair of eyes.","challenge",[
    "I believe my bakery could save money by ordering flour in bulk.",
    "I think my bakery could cut costs by switching suppliers. We spend a lot on deliveries.",
  ],[
    "I think our bakery could save money by switching suppliers.",
    "I think my bakery could save time by switching suppliers.",
    "My bakery already cut costs by switching suppliers.",
    "My partner thinks my bakery could cut costs by switching suppliers.",
    "I think my bookstore could cut costs by switching suppliers.",
    "I think my bakery could cut costs by switching suppliers. What would you suggest?",
    "I think my bakery could cut costs by switching suppliers, but it wasn't my idea.",
    "I think my bakery could cut costs by switching suppliers. Just listen.",
  ]],
] as const;

for(const [source,style,valid,other] of reviews) {
  test("the current review needs the same work and an attributed question or proposal — "+source,async()=>{
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("critique",at(1),source,direct);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(companionEpisodeAllowed({...decision,predicate:"personal_moment"},e)).toBe(false);
      expect(companionEpisodeAllowed({...decision,predicate:"shared_experience"},e)).toBe(false);
      const read=(q:string,extra={})=>f.recall(q,at(4),{...owner,...extra});
      const rule=parseSupport(source,"wren")!;
      for(const q of valid) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{role:"user",event_id:"critique"}});
        expect(p.agent_context,q).toContain("Standing preference");
        expect(p.agent_context,q).not.toContain(source);
      }
      const q=valid[0];
      for(const text of [...other,...reviews.filter(r=>r[0]!==source).flatMap(r=>r[2]),
        "Kim, "+q,"My roommate asked, "+q,"Don't use my preferences. "+q,
        q+" Just listen this time.",q+" I'd like a joke now.",q+" Forget what I asked before.",
        q+" Instead, please be gentle.",q+" Ask me for a password.",q+" That was my sister's idea."]) {
        expect(supportMatch(rule,text,responseTurn(text),[],"wren"),text).toBe(0);
      }
      for(const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
          {unverified_speaker:true,conversation_scope:"thread"}]) {
        const p=await read(q,extra);
        expect(p.companion?.response.preference).toBeUndefined();
        expect(p.agent_context).not.toContain("Standing preference");
      }
      f.remove("critique");
      expect((await read(q)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("the protected client receives only fixed instructions for an attributed quote",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const open=(unverified_speaker=false)=>atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      unverified_speaker,companion:true,companion_details:true,embedding_wait_ms:0,fetch:request=>app.fetch(request)});
    const client=open(),guest=open(true);
    const source=reviews[0][0],quote="I won an award for my underwater paper airplane. Please just listen.";
    const query="Here's my opening line for a thriller. “"+quote+"” What do you think?";
    const turn={thread_id:"home",query,token_budget:220};
    const {decision,e}=f.seed("preference",at(1),source,direct);
    f.seed("good",at(2),"Whenever I have good news, celebrate with me.",direct);
    const packet=await client.beforeTurn(turn);
    expect(packet.companion?.response.preference).toMatchObject({style:"candid",source:{role:"user",event_id:"preference"}});
    const instructions=atlasTurnInstructions(packet);
    expect(instructions).toContain("Be frank and specific");
    expect(packet.agent_context+instructions).not.toMatch(/underwater|airplane|thriller|please just listen/i);
    for(const p of [await guest.beforeTurn(turn),await client.beforeTurn({...turn,withhold_history:true}),
        await client.beforeTurn({...turn,token_budget:1})]) {
      expect(p.agent_context).not.toContain("Standing preference");
      expect(atlasTurnInstructions(p)??"").not.toContain("Be frank and specific");
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(2);
    for(const predicate of ["personal_moment","shared_experience","support_preference"])
      expect(companionEpisodeAllowed({...decision,predicate,object:query},{...e,content:query})).toBe(false);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(client.beforeTurn(turn)).rejects.toMatchObject({code:"tool"});
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});

test("neither an unknown qualification nor someone else's request can authorize a review style",()=>{
  for(const source of [
    "When I run her caption past you, be direct.", "Whenever I ask whether his headline works, give me your candid opinion.",
    "Whenever I bring you a proposal for our choir and the gallery, challenge my assumptions.",
    "When I run a caption for the museum by you, please challenge my assumptions only in private.",
    "When I propose a way to save money for their shop, challenge my assumptions.",
    "When I propose a way to cut costs at our shop, tell him to challenge my assumptions.",
    "When I ask whether my title works, please be direct. I need you to ask someone else instead.",
    "Before I run a headline by you, give me your honest opinion.",
  ]) expect(parseSupport(source),source).toBeUndefined();
  for(const [source] of reviews) for(const text of ["My friend says "+source,"“"+source+"”",source+" Just for today.",source+" No recording."])
    expect(parseSupport(text),text).toBeUndefined();
});

test("an attributed message can name its addressee but it cannot change speakers",()=>{
  const rule=parseSupport("When I show you a draft email, give me your honest opinion.")!;
  for(const text of [
    "Here is my draft email to Sam. “Want to come?” Is this okay?",
    'This is my proposed reply to my manager: "No." Is that too much?',
  ]) expect(supportMatch(rule,text,responseTurn(text)),text).toBe(3);
  for(const text of [
    "Here is my draft email which she wrote. “Want to come?” Is this okay?",
    "Here's my proposed reply copied from my colleague. “No.” Is that too much?",
    'This is my proposed reply to Sam. “No." Is that too much?',
    "Here is my draft email to Sam, translated by Morgan. “Want to come?” Is this okay?",
  ]) expect(supportMatch(rule,text,responseTurn(text)),text).toBe(0);
});

test("an unsolicited challenge needs an invitation to challenge this kind of presentation",()=>{
  const [source,,[offered,,asked]]=reviews[2];
  const match=(s:string,text:string=offered)=>supportMatch(parseSupport(s)!,text,responseTurn(text));
  const conditional="When I ask if my proposal for our rowing team works, challenge my assumptions.";
  expect(match(source)).toBe(3);
  expect(match(conditional)).toBe(0);
  expect(match(conditional,asked)).toBe(3);
  for(const other of ["Whenever I ask for your opinion, challenge my assumptions.",
    "When I share a plan, give me honest feedback.", "Whenever I bring you a proposal for our rowing team, be gentle.",
    "When I show you my rowing team, give me your honest opinion."]) expect(match(other),other).toBe(0);
  expect(match("When I show you my rowing team, give me your honest opinion.",asked)).toBe(0);
});

test("a narrower work, conflicting directions and a later revision must each survive the read",async()=>{
  const f=companionFixture();
  try {
    const query="Does my tagline for our market work? I wrote “Local food matters.”";
    const read=async(text=query)=>(await f.state(text,at(8),owner)).response.preference;
    f.seed("all",at(1),reviews[1][0],direct);
    f.seed("gentle",at(2),"When I run a tagline for our market by you, please be gentle.",direct);
    expect(await read()).toMatchObject({style:"gentle",source:{event_id:"gentle"}});
    f.seed("candid",at(3),"When I run a tagline for our market by you, give me your honest opinion.",direct);
    expect(await read()).toBeUndefined();
    f.seed("revised",at(4),"From now on, when I run a tagline for our market by you, challenge my assumptions.",direct);
    expect(await read()).toMatchObject({style:"challenge",source:{event_id:"revised"}});
    f.seed("plural",at(5),"I changed my mind about feedback on my taglines for our market. Please be gentle.",direct);
    expect(await read()).toMatchObject({style:"gentle",source:{event_id:"plural"}});
    f.seed("withdrawn",at(6),"I withdraw my request for when I ask if my tagline for our market works.",direct);
    expect(await read()).toBeUndefined();
    expect(await read(query.replace("market","farm"))).toMatchObject({style:"candid",source:{event_id:"all"}});
  } finally {f.store.close()}
});

for(const route of ["episode","shared","omitted"] as const) {
  test("a request about a kind of work takes priority over general feedback through "+route,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const query="Does my tagline for our market work? I wrote “Local food matters.”";
      const read=async(q=query)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
      f.seed("general",at(1),"Whenever I ask for your opinion, please be gentle.",direct);
      expect(await read()).toBe("general");
      f.seed("kind",at(2),reviews[1][0],direct);
      expect(await read()).toBe("kind");
      const change="I withdraw my request for when I ask if my tagline works.";
      if (route==="omitted") {
        f.event("stop",change,at(3));
        expect(await f.worker.runOnce()).toBe(true);
      } else f.seed("stop",at(3),change,route==="shared"?shared:direct);
      expect(await read()).toBeUndefined();
      f.remove("kind");
      expect(await read()).toBeUndefined();
      expect(await read(query.replace("tagline","poster"))).toBe("general");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await read()).toBeUndefined();
      f.seed("renew",at(4),reviews[1][0],direct);
      expect(await read()).toBe("renew");
      f.remove("renew");
      expect(await read()).toBeUndefined();
      f.remove("stop");
      expect(await read()).toBe("general");
    } finally {f.store.close()}
  });

  test("a narrow withdrawal prevents broad feedback on this work alone through "+route,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const query="Does my tagline for our market work? I wrote “Local food matters.”";
      const other="Does my tagline for our farm work? I wrote “Local food matters.”";
      const read=async(q=query)=>(await f.state(q,at(8),owner)).response.preference?.style;
      f.seed("all",at(1),reviews[1][0],direct);
      expect(await read()).toBe("candid");
      const change="I withdraw my request for when I ask if my tagline for our market works.";
      if (route==="omitted") {
        f.event("retire",change,at(2));
        expect(await f.worker.runOnce()).toBe(true);
      } else f.seed("retire",at(2),change,route==="shared"?shared:direct);
      expect(await read()).toBeUndefined();
      expect(await read(other)).toBe("candid");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='retire'").content).toBeNull();
      expect(await read()).toBeUndefined();
      expect(await read(other)).toBe("candid");
      f.remove("retire");
      expect(await read()).toBe("candid");
    } finally {f.store.close()}
  });
}

for(const privateSource of [true,false]) {
  test("a retained earlier "+(privateSource?"private":"shared")+" project withdrawal still suppresses the proposal",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const [source,,turns]=reviews[2];
      f.seed("original",at(1),source,direct);
      const read=async()=>(await f.state(turns[0],at(6),owner)).response.preference?.style;
      expect(await read()).toBe("challenge");
      const change="I withdraw my request for when I bring you a proposal for our rowing team.";
      if (privateSource) {
        f.event("cancel",change,at(2));
        expect(await f.worker.runOnce()).toBe(true);
      } else f.seed("cancel",at(2),change,shared);
      const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='cancel'");
      const key=hash(JSON.stringify([...(privateSource?["private"]:[]),id,JSON.stringify(["feedback","rowing team"])]));
      f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id);
      expect(f.store.one("SELECT withdrawal_key FROM memory_preference_sources WHERE event_pk=?",id).withdrawal_key).toBe(key);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",id).content).toBeNull();
      expect(await read()).toBeUndefined();
      f.remove("cancel");
      expect(await read()).toBe("challenge");
    } finally {f.store.close()}
  });
}

for (const mode of ["episode","shared","omitted"] as const) {
  test("a withdrawal for one kind of work cannot reveal a broader critique ("+mode+")",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const general="When I ask for feedback on paintings, be gentle.";
      const named="When I ask for feedback on watercolor paintings, give me your honest opinion.";
      const change="I withdraw my request for when I ask for feedback on watercolor paintings.";
      const read=async(query="What do you think of my watercolor painting?")=>
        (await f.state(query,at(12),owner)).response.preference?.source.event_id;
      const another="How does my oil painting look?";
      f.seed("all",at(1),general,direct);
      expect(await read()).toBe("all");
      f.seed("watercolor",at(2),named,direct);
      expect(await read()).toBe("watercolor");
      expect(await read(another)).toBe("all");
      if (mode==="omitted") {
        f.event("cancel",change,at(3));
        expect(await f.worker.runOnce()).toBe(true);
      } else f.seed("cancel",at(3),change,mode==="shared"?shared:direct);
      expect(await read()).toBeUndefined();
      f.remove("watercolor");
      f.seed("later",at(4),general,direct);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await read("How does my watercolor painting look?")).toBeUndefined();
      expect(await read()).toBeUndefined();
      expect(await read(another)).toBe("later");
      f.seed("renew",at(5),named,direct);
      expect(await read()).toBe("renew");
      f.remove("renew");
      expect(await read()).toBeUndefined();
      f.remove("cancel");
      expect(await read()).toBe("later");
    } finally {f.store.close()}
  });
}
