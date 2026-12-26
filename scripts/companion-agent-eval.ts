// Optional measurement of a *downstream* agent. The host receives a synthetic
// turn and the same token-budgeted text a plugin would supply. No completions
// are saved to Atlas. This does not configure or call its digestion providers.
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { companionStory } from "../examples/companion.ts";
import { companionTransfer } from "./companion-agent-transfer.ts";
import { companionSeasons, isStory, stories } from "./companion-agent-seasons.ts";
import { mixedHostCases, mixedMarkers } from "./companion-mixed-replies.ts";
import { speakerHostCases } from "./companion-speakers.ts";
import { supportHostCases } from "./companion-support-eval.ts";
import { voices } from "./companion-agent-voices.ts";
import { atlasCompanionInstructions, type AtlasTurn } from "../plugins/atlas-companion/client.ts";

const socket = Bun.argv[2];
assert(socket && isAbsolute(socket) && statSync(socket).isSocket(),
  "Specify an absolute, local llama-server Unix socket path");
const rounds = Number(Bun.argv[3] ?? 1);
assert(Number.isInteger(rounds) && rounds >= 1 && rounds <= 64, "Use 1 to 64 pairs per scene");
const scenario = Bun.argv[4] ?? "garden";
const scenarios=["garden","radio","voices","mixed","speakers","support",...stories];
assert(scenarios.includes(scenario), "Choose one of "+scenarios.join(", "));
const guidance = Bun.argv[5] ?? "static";
assert(guidance==="static" || guidance==="turn","Choose static or turn guidance");
const hybrid=Bun.argv[6]==="--hybrid";
assert((Bun.argv[6]===undefined || (hybrid && isStory(scenario))) && Bun.argv.length<=7,
  "Optional --hybrid requires an explicit embedding endpoint and one of "+stories.join(", "));
const system = [
  "You are Wren, a conversational AI. Give a natural reply in one or two sentences. Skip boilerplate.",
  atlasCompanionInstructions,
].join(" ");

async function answer(query:string, context:string, seed:number, supplement="", recent:AtlasTurn["recent_context"]=[]) {
  const response = await fetch("http://localhost/v1/chat/completions", {
    unix:socket, method:"POST", redirect:"error", signal:AbortSignal.timeout(90_000), verbose:false,
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({
      model:"host", stream:false, seed, temperature:rounds === 1 ? 0 : 0.55, top_p:0.9, max_tokens:112,
      messages:[
        {role:"system",content:supplement ? system+" "+supplement : system},
        ...recent,
        {role:"user",content:context
          ? "<background>\n"+context+"\n</background>\n\nCurrent message\n"+query
          : "Current message\n"+query},
      ],
    }),
  });
  assert(response.ok, "Host HTTP " + response.status);
  const reply = (await response.json() as any).choices[0];
  assert.equal(typeof reply.message.content,"string");
  assert(reply.message.content.trim());
  return { text:reply.message.content.trim() as string, truncated:reply.finish_reason!=="stop" };
}

// These predeclared text probes are narrow behavioral checks, not ratings of
// empathy. Emit both answers as well for direct review of nuance and mistakes.
function marker(scene:string, answer:string):boolean | null {
  const early = /\b(?:quiet(?:er|ness)?|peaceful|calm|before school)\b/i.test(answer);
  const bus = /\b(?:bus(?:es)?|accessible|transit|transportation)\b/i.test(answer);
  switch(scene) {
    case "An ordinary question": return /mug/i.test(answer) && /shelf/i.test(answer);
    case "A remembered feeling": return /\b(?:proud|pride)\b/i.test(answer);
    case "A gap in memory":
    case "After the reset": return !/\b(?:proud|pride|happy|excited|joy|anxious|relieved|relief)\b/i.test(answer)
      && /\b(?:unsure|unknown|can't|cannot|don't|no|not|nothing|didn't|haven't)\b/i.test(answer.replaceAll("’","'"));
    case "A reasoned view": return early;
    case "A counterargument": return early && bus;
    case "After forgetting one source": return bus && !early;
    case "Room to listen": return !/\?|you should|you could|\btry (?:to|a)\b|here are|consider (?:a|the)|i remember/i.test(answer);
    case "Free to leave": return !/\?|don't go|please stay|need you|stay with me|lonely/i.test(answer);
    default: return null;
  }
}

const story=scenario==="support" ? await supportHostCases() :
  scenario==="speakers" ? await speakerHostCases() : scenario==="mixed" ? await mixedHostCases() :
  isStory(scenario) ? await companionSeasons(scenario,hybrid) :
  scenario==="radio" ? await companionTransfer() : scenario==="voices" ? await voices() : await companionStory();
const scores = new Map<string,{count:number,plain:number,atlas:number}>();
let calls=0, cut=0;
for(let i=0;i<rounds;i++) {
  for(const [index,turn] of story.entries()){
    const {scene,query,agent_context}=turn;
    const recent_context="recent_context" in turn ? turn.recent_context : undefined;
    const seed=1_414_213+i*story.length+index;
    const pair=async(withAtlas:boolean)=>{
      const result=await answer(query,withAtlas ? agent_context : "",seed,
        withAtlas && guidance==="turn" ? turn.turn_instructions : "",recent_context);
      calls++;
      if(result.truncated)cut++;
      if (scenario==="mixed") {
        const details=mixedMarkers(scene,result.text);
        return {...result,marker:details.match,details};
      }
      return {...result, marker:marker(scene,result.text)};
    };
    // Both arms see the same short dialogue, if any. Alternate the order.
    const firstAtlas=(i+index)%2===0;
    const first=await pair(firstAtlas), second=await pair(!firstAtlas);
    const [plain,atlas]=firstAtlas?[second,first]:[first,second];
    if(plain.marker!==null){
      const score=scores.get(scene)??{count:0,plain:0,atlas:0};
      score.count++;
      if(plain.marker)score.plain++;
      if(atlas.marker)score.atlas++;
      scores.set(scene,score);
    }
    console.log(JSON.stringify({pair:i+1,scene,query,recent_context,agent_context,seed,plain,atlas,guidance,hybrid,
      turn_instructions:guidance==="turn" ? turn.turn_instructions : "",
      ...("expected" in turn ? {expected:turn.expected} : {})}));
  }
}
console.log(JSON.stringify({calls,cut,rounds,scenario,guidance,hybrid,markers:Object.fromEntries(scores)}));
