import type { Reader } from "../src/companion-reader.ts";
// Frozen stories with speaker changes, follow-ups and withdrawals. The
// reviewed host never receives the rubric or source keys.
import assert from "node:assert/strict";
import { runStory, type Actions } from "./companion-agent-transfer.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { Inference, type MemoryInference } from "../src/inference.ts";
import { setting } from "../src/config.ts";
import { offline } from "../tests/companion-fixture.ts";
import type { AtlasTurn } from "../plugins/atlas-companion/client.ts";

export const longitudinalStories=["seasons","years","island","viewpoints","weave"] as const;
export const stories=[...longitudinalStories,"contenders","echoes","rooms","trios","passages","empathy","minors","switch","rookery","washday","lessons","preserves"] as const;
export type Story=typeof stories[number];
export function isStory(name:string):name is Story {
  return stories.some(label=>name===label);
}
export type Step =
  | { action:"add"; role:"user"|"assistant"; daysAgo:number; key:string; text:string;
      kind:"assertion"|"episode"; subject:string; predicate:string; object:string; replaces?:string }
  | { action:"ask"; scene:string; query:string; expected:string; sources?:string[];
      recent_context?:AtlasTurn["recent_context"] }
  | { action:"forget"; key:string };

function validateStory(name:string):asserts name is Story {
  assert(isStory(name),"Choose "+stories.join(", "));
}

// Validate the complete fixture before opening a store or sending a single
// synthetic string to an explicitly enabled encoder.
function validateSteps(steps:Step[]) {
  assert(Array.isArray(steps) && steps.length>0,"Expected a nonempty story");
  const seen=new Set<string>(), live=new Set<string>(), scenes=new Set<string>();
  const text=(s:unknown)=>typeof s==="string" && s.trim().length>0;
  const role=(s:unknown)=>s==="user" || s==="assistant";
  for (const step of steps) {
    if (step.action==="add") {
      assert([step.key,step.text,step.subject,step.predicate,step.object].every(text));
      assert(role(step.role) && (step.kind==="assertion" || step.kind==="episode"));
      assert(Number.isInteger(step.daysAgo) && step.daysAgo>0);
      assert(!seen.has(step.key),"Duplicate source " + step.key);
      if (step.replaces!==undefined) assert(live.has(step.replaces),"Missing target " + step.replaces);
      seen.add(step.key);
      live.add(step.key);
    } else if (step.action==="forget") {
      assert(live.delete(step.key),"Missing source " + step.key);
    } else {
      assert(step.action==="ask" && [step.scene,step.query,step.expected].every(text));
      assert(!scenes.has(step.scene),"Duplicate scene " + step.scene);
      scenes.add(step.scene);
      if (step.sources!==undefined) assert(Array.isArray(step.sources) && step.sources.every(key=>seen.has(key)));
      if (step.recent_context!==undefined)
        assert(Array.isArray(step.recent_context) && step.recent_context.every(m=>role(m.role) && text(m.content)));
    }
  }
  assert(scenes.size>0,"A story must include a question");
}

export function storyEncoder():MemoryInference {
  const url=setting("EMBED_URL"), model=setting("EMBEDDING_MODEL");
  assert(url && model && setting("EMBEDDING_DISABLED")!=="true",
    "Set THE_ATLAS_EMBED_URL and THE_ATLAS_EMBEDDING_MODEL to an enabled, running Atlas embedding endpoint");
  const inference=new Inference();
  let dimensions=0;
  return {
    ...offline,
    async embed(texts) {
      assert(url===setting("EMBED_URL") && model===setting("EMBEDDING_MODEL") && setting("EMBEDDING_DISABLED")!=="true",
        "Embedding configuration changed");
      const result=await inference.embed(texts);
      assert.equal(result.model,model,"Embedding model changed");
      dimensions ||= result.vectors[0].length;
      assert(result.vectors.every(v=>v.length===dimensions),"Embedding dimensions changed");
      return result;
    },
    close:()=>inference.close(),
  };
}

export async function storySteps(scenario:Story) {
  validateStory(scenario);
  const steps:Step[]=await Bun.file(import.meta.dir+"/fixtures/companion-"+scenario+".json").json();
  validateSteps(steps);
  return steps;
}

export async function playStep({add,ask,forget}:Actions,step:Step) {
  if (step.action==="add") {
    const {key,daysAgo,text,kind,subject,predicate,object,replaces,role}=step;
    // The original script proposed shared_experience even for accounts
    // without an explicit emotion. Preserve the exact speaker and words.
    // Try the separate narrative representation where appropriate. Both
    // use the same source guard and only explicit cues can shape affect.
    const narrative=predicate==="shared_experience" && role==="user" &&
      !companionEpisodeAllowed({kind,subject,predicate,object,scope:"agent:wren"},
        {agent_id:"wren",author_id:"alex",role,content:text});
    await add(key,daysAgo,text,{kind,subject,predicate:narrative?"personal_moment":predicate,object},replaces,role);
  } else if (step.action==="forget") await forget(step.key);
  else await ask(step.scene,step.query,step.expected,true,step.recent_context,step.sources);
}

export async function companionSeasons(scenario:Story="seasons", hybrid=false, reader?:Reader, onRead?:(elapsedMs:number)=>void) {
  assert.equal(typeof hybrid,"boolean","Expected a boolean hybrid flag");
  const steps=await storySteps(scenario);
  const inference=hybrid ? storyEncoder() : undefined;
  try {
    return await runStory(scenario,async actions=>{
      for (const step of steps) await playStep(actions,step);
    },false,inference,reader,onRead);
  } finally { await inference?.close?.(); }
}

if (import.meta.main) {
  const args=Bun.argv.slice(2);
  const hybrid=args.at(-1)==="--hybrid";
  if (hybrid) args.pop();
  assert(args.length<=1,"Usage: bun scripts/companion-agent-seasons.ts ["+stories.join("|")+"] [--hybrid]");
  const scenario=args[0]??"seasons";
  validateStory(scenario);
  console.log(JSON.stringify(await companionSeasons(scenario,hybrid),null,2));
}
