import {expect,test} from "bun:test";
import {join} from "node:path";
import {atlasCompanion,atlasTurnInstructions,pairedHistoryGuidance} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {personalRestriction} from "../src/companion-cues.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const query="Remind me of the time I dropped my camera at the waterfall and your earlier view on waterproof cases.";
const warning="My sister has a clear view of my screen.";
const subject="waterproof cases",object="they protect the controls from spray";
const story="I dropped my camera at the waterfall and cracked the lens cap.";

test("a remembered opinion and a device are distinct from a view of the conversation",()=>{
  for(const text of [query,"Revisit your original view on spare parts and the time I fixed my monitor.",
    "Please tell me about my lost phone and your initial view regarding the new tram.",
    "Bring back my story about the broken tablet and your prior view about river cruises."]) {
    expect(personalRestriction(text),text).toBeUndefined();
    expect(personalRestriction("Where do I live?",text),text).toBeUndefined();
  }
  for(const risk of [warning,"They can view my phone.","My friends are viewing the chat.",
    "We're live on camera.","I'm sharing my screen.","I'm borrowing my brother's account.",
    "I'll show your answer to my team.","Remind me of your earlier view on my screen.",
    "Tell me about my phone and your earlier view on the big screen.",
    "Revisit your prior view on travel bags and my sister's view of the phone.",
    ...["while my sister sits beside me","and I am on camera","in front of my cousin",
      "for my sister","and I share the camera with my brother"].map(tail=>query.slice(0,-1)+" "+tail+".")]) {
    expect(personalRestriction(risk),risk).toBe("public");
    expect(personalRestriction(risk+" "+query),risk).toBe("public");
    expect(personalRestriction(query+" "+risk),risk).toBe("public");
    expect(personalRestriction(query.slice(0,-1)+", but "+risk),risk).toBe("public");
    expect(personalRestriction(query,risk),risk).toBe("public");
    expect(personalRestriction(query,query,[risk,query]),risk).toBe("public");
    expect(personalRestriction(query,risk,[risk,risk]),risk).toBe("public");
  }
});

const python=Bun.which("python3");
const script=String.raw`
import json, sys
sys.path.insert(0, sys.argv[1])
from atlas_companion import Atlas
data = json.load(sys.stdin)
options = dict(url=data["url"], token=data["token"], agent_id="wren", companion=True)
owner = Atlas(**options, thread_id="home", verified_owner=True, companion_details=True)
packet = owner.before_turn(data["query"], token_budget=220)
assert packet.agent_context == data["background"] and packet.turn_instructions == data["guide"]
for controls in [dict(withhold_history=True), dict(recent_context=[{"role":"user","content":data["warning"]}]*2)]:
    packet = owner.before_turn(data["query"], **controls)
    assert packet.history_withheld and not packet.agent_context
for host in [Atlas(**options, thread_id="guest"), Atlas(**options, thread_id="home", verified_owner=True)]:
    assert not host.before_turn(data["query"]).agent_context
`;

test("both clients respect audience and details permission through correction and both deletion orders",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch:req=>app.fetch(req)});
  const saved=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const options={endpoint:server.url.origin+"/mcp",token:f.owner.token,companion:true,embedding_wait_ms:0};
    const owner=atlasCompanion({...options,companion_details:true});
    const turn={query,thread_id:"home",token_budget:220};
    const read=async(account:string|null,view:string|null)=>{
      const p=await owner.beforeTurn(turn);
      const which=account ? view?"both":"account" : view?"opinion":"neither";
      const guide=pairedHistoryGuidance[which];
      expect(atlasTurnInstructions(p)).toBe(guide);
      expect(p.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(account?[account]:[]);
      expect(p.companion?.opinions.flatMap(o=>o.basis.map(b=>b.source.event_id))).toEqual(view?[view]:[]);
      expect(p.agent_context.includes(story)).toBe(!!account);
      expect(p.agent_context.includes(object)).toBe(!!view);
      expect(JSON.stringify(p)).not.toMatch(/campsite|replacement strap|passed away/);
      if (!python) return;
      const child=Bun.spawn([python,"-I","-B","-c",script,join(import.meta.dir,"../plugins/atlas-companion")],{
        stdin:Buffer.from(JSON.stringify({url:server.url.origin,token:f.owner.token,query,warning,background:p.agent_context,guide})),
        stdout:"ignore",stderr:"pipe",timeout:6000,
      });
      const err=await new Response(child.stderr).text();
      expect(err.includes(f.owner.token)).toBe(false);
      expect(err).toBe("");
      expect(await child.exited).toBe(0);
    };
    const moment={predicate:"personal_moment"};
    const stance=(key:string)=>f.seed(key,at(3),"I favor "+subject+" because "+object+".",
      {subject,predicate:"agent_favors",object},assistant);
    f.seed("near",at(1),"I dropped my camera at the campsite and scratched the strap buckle.",moment);
    f.seed("story",at(2),story,moment);
    stance("view");
    await read("story","view");
    for(const controls of [{withhold_history:true},{recent_context:[warning,warning].map(content=>({role:"user" as const,content}))}]) {
      const p=await owner.beforeTurn({...turn,...controls});
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.agent_context).toBe("");
    }
    for(const unverified_speaker of [true,false]) {
      const p=await atlasCompanion({...options,unverified_speaker}).beforeTurn({...turn,thread_id:"other"});
      expect(p.retrieval.conversation_scope).toBe(unverified_speaker?"thread":"agent");
      expect(p.agent_context).toBe("");
      expect(p.companion?.response.paired_history).toBeUndefined();
    }
    f.event("story","I bought a replacement strap.",at(2),{revision:2});
    await read(null,"view");
    f.remove("story",3);
    f.seed("sensitive",at(4),story+" My father passed away.",moment);
    await read(null,"view");
    f.remove("sensitive");
    f.remove("view");
    await read(null,null);
    f.seed("fresh",at(5),story,moment);
    stance("other-view");
    await read("fresh","other-view");
    f.remove("other-view");
    await read("fresh",null);
    f.remove("fresh");
    await read(null,null);
  } finally {
    if (saved===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=saved;
    await server.stop(true);
    f.store.close();
  }
},15_000);
