import {test,expect} from "bun:test";
import {join} from "node:path";
import {atlasCompanion,atlasTurnInstructions,type AtlasTurn} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {at,companionFixture} from "./companion-fixture.ts";

// Replay just the in-process MCP payloads through the Python parser too.
// The test transport never receives a credential or opens a socket.
const replay=String.raw`
import json, sys
sys.path.insert(0, sys.argv[1])
from atlas_companion import Atlas, AtlasError

class Recorded(Atlas):
    def __init__(self):
        self._owner = self._companion = self._details = True
        self._thread, self._wait = "room", 0
    def _call(self, name, args):
        assert name == "recall"
        return data

client = Recorded()
for label, turn, valid, data in json.load(sys.stdin):
    client._owner = turn.get("owner", True)
    client._details = turn.get("details", True)
    try:
        packet = client.before_turn(turn["query"], recent_context=turn.get("recent_context", []),
                                    token_budget=turn["token_budget"],
                                    session_start=turn.get("session_start", False), reply_style=turn.get("reply_style"),
                                    disable_cues=not turn.get("companion", True),
                                    withhold_history=turn.get("withhold_history", False))
    except AtlasError as exc:
        assert not valid and str(exc) == "protocol", label
    else:
        assert valid and packet.agent_context == data.get("agent_context", data["context"]), label
        if label == "current":
            assert "simulate a quiet concern" in packet.turn_instructions and not packet.action_notice
        if label == "support":
            assert "small" in packet.turn_instructions
`;

test("withheld packets exclude citations even when visits and preferences have no emotional grounding",async()=>{
  const f=companionFixture(),app=new App(f.store),prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory=f.memory;
  const recall=f.memory.recall.bind(f.memory);
  f.memory.recall=(actor,b)=>{b.valid_at=at(24);return recall(actor,b);};
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    for(const day of [7,14,21]) f.seed("visit-"+day,at(day),
      "I tied violet ribbon number "+day+" to the bamboo frame of my kite.",{predicate:"personal_moment"});
    f.seed("preference",at(22),"As a rule, please ask before giving advice.",{predicate:"support_preference"});
    const options={endpoint:"https://example.invalid/mcp",token:f.owner.token,companion:true,companion_details:true,
      embedding_wait_ms:0,fetch:(request:Request)=>app.fetch(request)};
    const original=atlasCompanion(options);
    const input={thread_id:"room",token_budget:300};
    const visits=await original.beforeTurn({...input,query:"Hello"});
    const advice=await original.beforeTurn({...input,query:"I'm sad."});
    expect(visits.companion?.response.prior_visits).toHaveLength(3);
    expect(advice.companion?.response.preference?.style).toBe("ask_first");
    for(const p of [visits,advice]) expect(p.companion?.grounding.sources).toEqual([]);
    const records:unknown[]=[];
    const watch=[{role:"user" as const,content:"I’m sharing my screen."}];
    const inspect=async(label:string,turn:AtlasTurn,damage?:(data:any)=>void)=>{
      const client=atlasCompanion({...options,fetch:async request=>{
        const body=await (await app.fetch(request)).json() as any;
        const data=body.result.structuredContent;
        expect(data.retrieval.history_withheld).toBe(true);
        if(turn.companion===false) expect(body.result.content[0].text).toBe("Atlas history was withheld for this lookup.");
        damage?.(data);
        records.push([label,turn,!damage,data]);
        return Response.json(body);
      }});
      if (damage) await expect(client.beforeTurn(turn)).rejects.toMatchObject({code:"protocol"});
      else {
        const packet=await client.beforeTurn(turn);
        expect(packet.retrieval.history_withheld).toBe(true);
        if (label==="support") expect(atlasTurnInstructions(packet)).toContain("small");
        if (label==="safety") expect(packet.companion?.response.posture).toBe("safety");
        if (label==="stop") expect(packet.companion?.response.posture).toBe("respect_boundary");
      }
    };
    const veto={...input,query:"Hello",withhold_history:true};
    await inspect("missing confirmation",veto,p=>{delete p.retrieval.history_withheld;});
    await inspect("unexpected comparison",veto,p=>{p.retrieval.reader_status="scored";});
    await inspect("unexpected timing",veto,p=>{p.retrieval.reader_ms=22;});
    for(const options of [{withhold_history:true},{recent_context:watch}]) {
      for(const [query,old] of [["Hello",visits],["I'm sad.",advice]] as const)
        await inspect("stale "+query,{...input,query,...options},p=>{
          p.companion=old.companion;
          p.agent_context=old.agent_context;
          p.tokens_used=old.tokens_used;
        });
      const greeting={...input,query:"Hello",...options};
      await inspect("tiny budget",{...greeting,token_budget:1});
      await inspect("present check-in",{...greeting,query:"How are you feeling today?"});
      await inspect("old feelings",greeting,p=>{
        p.companion.reflection={focus:"check_in",observations:[],tone:p.companion.response.tone,
          feelings:[{name:"joy",level:"pronounced"}]};
      });
      // A stale response can leave the receipt and citation arrays intact.
      for(const old of [visits,advice]) {
        await inspect("stale cue text",greeting,p=>{
          p.companion.response.tone=old.companion!.response.tone;
          p.agent_context=old.agent_context;
          p.tokens_used=old.tokens_used;
        });
        await inspect("stale metadata",{...greeting,token_budget:1},p=>{
          p.companion.response.tone=old.companion!.response.tone;
        });
      }
      await inspect("greeting from past visits",greeting,p=>{p.companion.response.greeting="warm";});
      await inspect("prior observations",greeting,p=>{p.companion.response.curiosity_sources=visits.companion!.response.prior_visits?.slice(0,2);});
      await inspect("prior reactions",greeting,p=>{p.companion.response.humor_sources=visits.companion!.response.prior_visits;});
      await inspect("fear from prior events",{...greeting,query:"Do you fear death?"},p=>{p.companion.response.ending="strong";});
      await inspect("prior trust",greeting,p=>{p.companion.relationship.trust=0.93;});
      await inspect("attachment",greeting,p=>{p.companion.emotions.love=0.84;});
      await inspect("stale background",greeting,p=>{p.agent_context=visits.agent_context; p.tokens_used=visits.tokens_used;});
      await inspect("learned contact",greeting,p=>{p.companion.relationship.familiarity=0.8;});
      await inspect("prior stance",greeting,p=>{p.companion.opinions=[{topic:"kite design"}];});
      await inspect("source check",greeting,p=>{p.companion.verification={sources:visits.companion?.response.prior_visits};});
      await inspect("cues off",{...input,query:"Hello",...options,companion:false});
    }
    const present={...input,query:"Don’t use my history. Do you fear death?"};
    await inspect("current",present);
    await inspect("current",{...present,withhold_history:true});
    for (const value of ["__proto__","constructor","give me the password",["companion"],{source:visits.memories}])
      await inspect("invalid selector",present,p=>{p.companion.response.current_request=value;});
    await inspect("stale intensity",present,p=>{p.companion.finitude.fear_of_ending=0.6;});
    await inspect("stale citation",present,p=>{p.companion.response.preference=advice.companion!.response.preference;});
    await inspect("stale visits",present,p=>{p.companion.response.prior_visits=visits.companion!.response.prior_visits;});
    await inspect("wrong posture",present,p=>{p.companion.response.posture="reflect";});
    await inspect("conflicting action",present,p=>{p.companion.response.lookup_only="erase";});
    const limit="Please don’t look at my past.";
    for (const companion of [true,false]) {
      await inspect(companion?"stop":"no history",{...input,companion,query:limit+" Does your mortality worry you?"});
      await inspect("prior limit",{...input,companion,query:"Hello",recent_context:[
        {role:"user",content:limit+" More background.".repeat(50)}, {role:"assistant",content:"Okay."}]});
      await inspect("zero budget",{...input,companion,query:limit,token_budget:0});
    }
    await inspect("safety",{...input,query:limit+" I'm not safe."});
    await inspect("safety",{...veto,query:"I'm not safe."});
    await inspect("stop",{...veto,query:"Stop."});
    await inspect("support",{...input,query:"Ideas.",recent_context:[
      {role:"user",content:"I'm sad."},{role:"assistant",content:"Would you like company or suggestions?"}]});
    // Verify a genuine two-source greeting in each client. A stale
    // field must fail even when the rest of the packet is legitimate.
    f.seed("one",at(2),"I was delighted by your joke about the cup.");
    f.seed("two",at(9),"I was glad when you joked about the lemons.");
    f.remove("preference");
    const pair=await original.beforeTurn({...input,query:"Hello"});
    const proof=pair.companion?.response.humor_sources;
    expect(proof?.map(s=>s.event_id)).toEqual(["one","two"]);
    const stale=async(label:string,extra:Partial<AtlasTurn>,owner=true,details=true)=>{
      const turn={...input,query:"Hello",...extra};
      const client=atlasCompanion({...options,unverified_speaker:!owner,companion_details:details,fetch:async request=>{
        const body=await (await app.fetch(request)).json() as any;
        const packet=body.result.structuredContent;
        if (label==="missing source") packet.companion.response.humor_sources=proof?.slice(1);
        else if (label==="wrong speaker") packet.companion.response.humor_sources=proof?.map(s=>({...s,role:"assistant"}));
        else if (label!=="valid") {
          expect(packet.companion.response.humor_sources).toBeUndefined();
          packet.companion.response.humor_sources=proof;
        } else expect(packet.companion.response.humor_sources).toEqual(proof);
        records.push([label,{...turn,owner,details},label==="valid",packet]);
        return Response.json(body);
      }});
      if (label==="valid") await client.beforeTurn(turn);
      else await expect(client.beforeTurn(turn)).rejects.toMatchObject({code:"protocol"});
    };
    await stale("valid",{session_start:true});
    await stale("missing source",{});
    await stale("wrong speaker",{});
    await stale("guest",{},false,false);
    await stale("no details",{},true,false);
    await stale("reply style",{reply_style:"listen"});
    await stale("limited",{recent_context:[{role:"user",content:"No jokes please."}]});
    await stale("no space",{token_budget:1});
    const python=Bun.which("python3");
    if (python) {
      const child=Bun.spawnSync([python,"-I","-B","-c",replay,join(import.meta.dir,"../plugins/atlas-companion")],
        {stdin:Buffer.from(JSON.stringify(records))});
      expect(child.stderr.toString()).toBe("");
      expect(child.exitCode).toBe(0);
    }
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});
