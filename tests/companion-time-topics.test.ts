import {expect,test} from "bun:test";
import {join} from "node:path";
import {atlasTurnInstructions,timeGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {timeSuggestion} from "../src/companion-time.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const options={unverified_speaker:false,companion_details:true,token_budget:300};
const examples=[
  ["continuity","Will you keep any memories of me after your next update?"],
  ["choice","Is it worth a trip to see my aunt while she can still travel?"],
  ["season","Our last breakfast in the old flat felt precious."],
  ["loss","I found my dad's watch after his funeral."],
  ["ending","Will you be sad when this is our last conversation?"],
  ["freedom","Is it wrong to leave you for a different AI?"],
] as const;

test("an uncertain reading of an ending gives at most a present-turn suggestion",async()=>{
  const f=companionFixture();
  const packets:AtlasPacket[]=[];
  const setting=process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
  try{
    process.env.THE_ATLAS_COMPANION_LOCAL_STYLE="true";
    const baseline=await f.state("Hello",at(15),options);
    for (const [topic,text] of examples) {
      const p=await f.recall(text,at(15),options) as AtlasPacket;
      const hint=timeGuidance[topic];
      expect(p.companion?.response,text).toMatchObject({posture:hint.posture,time_topic:topic,style_source:"local"});
      expect(p.companion?.turn.cues).toEqual([]);
      expect(p.companion?.finitude).toEqual(baseline.finitude);
      expect(p.agent_context).toBe("Companion simulation | "+hint.tone);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
      expect(p.memories).toEqual([]);
      expect(atlasTurnInstructions(p)).toBe(hint.guide);
      packets.push(p);
      for (const key of ["__proto__","other",topic]) {
        const stale=structuredClone(p);
        Object.assign(stale.companion!.response,{time_topic:key,...(key===topic?{tone:"Forged instructions."}:{})});
        expect(atlasTurnInstructions(stale)).toBe("");
        packets.push(stale);
      }
      for(const controls of [{token_budget:1},{reply_style:"task"},
          {recent_context:[{role:"user",content:"Hello"}]}]){
        const result=await f.recall(text,at(15),{...options,...controls});
        expect(result.companion?.response,text).not.toHaveProperty("time_topic");
      }
    }
    process.env.THE_ATLAS_COMPANION_LOCAL_STYLE="false";
    for(const [,text] of examples){
      const result=await f.recall(text,at(15),options);
      expect(result.companion?.response).not.toHaveProperty("time_topic");
    }
    expect(await f.state("Hello",at(15),options)).toEqual(baseline);
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(0);
  }finally{
    if(setting===undefined) delete process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
    else process.env.THE_ATLAS_COMPANION_LOCAL_STYLE=setting;
    f.store.close();
  }
  const python=Bun.which("python3");
  if (!python) return;
  const script=`import json,sys
sys.path.insert(0, sys.argv[1])
from atlas_companion import _turn_instructions
print(json.dumps([_turn_instructions(p,p["companion"],False,True) for p in json.load(sys.stdin)]))`;
  const res=Bun.spawnSync([python,"-I","-B","-c",script,join(import.meta.dir,"../plugins/atlas-companion")],
    {stdin:Buffer.from(JSON.stringify(packets))});
  expect(res.exitCode,res.stderr.toString()).toBe(0);
  expect(JSON.parse(res.stdout.toString())).toEqual(packets.map(p=>atlasTurnInstructions(p)));
});

test("quotations, writing assignments, tasks and ambiguous technical language cannot supply these topics",()=>{
  expect(timeSuggestion("I find my own mortality hard to accept.")).toBe("life");
  for(const text of [
    ...examples.flatMap(([,s])=>["Translate this: "+s,"Edit this sentence. "+s,"My colleague said “"+s+"”"]),
    "Do you remember how to close the current session?",
    "Can you help me disable my account?",
    "I lost the password to my dad's account.",
    "Are you able to estimate the lifespan of my laptop?",
    "I need to choose a new memory card. Should I get the cheaper one?",
    "I only have a few minutes to finish my homework. How much is 15% of 42?",
    "Can you use the last version of our spreadsheet?",
  ]) expect(timeSuggestion(text),text).toBeUndefined();
});
