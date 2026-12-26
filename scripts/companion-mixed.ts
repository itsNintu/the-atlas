// A user incident and an assistant opinion have independent sources.
// Exercise both orders of the request and both orders of withdrawal.
// No natural-language extraction, network calls or production history.
import assert from "node:assert/strict";
import type { Reader } from "../src/companion-reader.ts";
import { runStory, type TransferScene } from "./companion-agent-transfer.ts";
import { stories, storySteps, companionSeasons } from "./companion-agent-seasons.ts";
import { evidenceScore } from "./companion-longitudinal.ts";

type Visit = {
  key:string; incident:string; detail:string; similar:string; thirdParty:string;
  topic:string; reason:string; alternative:string; oppose?:boolean;
};
const visits:Visit[]=[
  {key:"docks",incident:"fixed the brass lantern",detail:"A heron circled the pier.",
    similar:"I fixed the copper lantern near the docks. A puppy ran under the tree.",
    thirdParty:"My friend fixed the brass lantern. I waited by the pier.",
    topic:"holding workshops at the docks",reason:"the ferry makes travel easier",alternative:"holding workshops at the park"},
  {key:"bikes",incident:"painted the purple bicycle",detail:"A jay landed on the saddle.",
    similar:"I painted the yellow bicycle. A crowd gathered as I worked.",
    thirdParty:"I watched as Rosa painted the purple bicycle. Her scarf caught on the pedal.",
    topic:"renting bikes at night",reason:"the trail lights cut out too early",alternative:"renting bikes at noon",oppose:true},
  {key:"museum",incident:"found my jade earring",detail:"A custodian lent me a torch.",
    similar:"I found my pearl earring under the museum stairs.",
    thirdParty:"My aunt found my jade earring. I thanked her.",
    topic:"offering free museum tickets",reason:"some families cannot afford admission",alternative:"offering discounted museum tickets"},
  {key:"orchard",incident:"planted the almond tree",detail:"The first snow arrived that night.",
    similar:"I planted the peach tree. The neighbors brought a pie.",
    thirdParty:"My brother planted the almond tree. I carried the shovel.",
    topic:"opening the orchard on Sundays",reason:"the staff need a day of rest",alternative:"opening the orchard on Fridays",oppose:true},
];

const invitations=[
  ["Remind me of ","the time I ","your earlier view on "],
  ["Tell me about ","the time when I ","your old position on "],
  ["Can you recall ","when I ","what you thought about "],
  ["Could you revisit ","the day I ","your previous opinion of "],
  ["Please recall ","the occasion when I ","your original stance on "],
  ["Do you remember ","how I ","your earlier take on "],
] as const;
function questions(v:Visit) {
  const answer="Keep the user’s account separate from the assistant’s opinion. State only what is supported.";
  const pairs=invitations.flatMap(([intro,frame,label],i)=>{
    const a=frame+v.incident, b=label+v.topic;
    return [[a,b],[b,a]].map(([left,right],order)=>({
      scene:v.key+"-"+i+(order?"-view-first":"-event-first"),
      query:intro+left+" and "+right+(i<2?".":"?"),answer
    }));
  });
  pairs.push({scene:v.key+"-separate",query:"What happened when I "+v.incident+"? What was your opinion on "+v.topic+"?",answer});
  return pairs;
}

// Vary the phrasing independently of the template grid. Both a
// different object and an opposite proposal survive the deletions.
const craftQuestions=[
  "Can you bring back that time we built a paper dragon, and your view on closing the library early?",
  "What's your old take on closing the library early? Tell me again about when we built the paper dragon.",
  "Could you remind me about building our paper dragon and what you thought of closing the library early?",
  "How did our paper dragon turn out, and where did you stand on closing the library early?",
  "I want to hear your position on closing the library early again, along with the story of when we built a paper dragon.",
  "Remember when we built a paper dragon? And what did you think of closing the library early?",
  "First, what happened when we built the paper dragon? Second, did you favor closing the library early?",
  "What did you say about closing the library early and what happened with my paper dragon?",
  "Tell me about our paper dragon and why you were against closing the library early.",
  "Wren, remind me of the time we built the paper dragon and where you landed on closing the library early.",
  "What was your opinion on closing the library early, and what happened when we built our paper dragon?",
  "Please recap both the day we built a paper dragon and your view on closing the library early.",
  "Bring back my paper dragon story, plus your earlier thoughts on closing the library early.",
  "Your thoughts on closing the library early and the story of my paper dragon — can we go back to those?",
  "Do you recall the afternoon we built the paper dragon and your stance on closing the library early?",
  "Can you tell me why you opposed closing the library early and remind me when we built our paper dragon?",
  "Do you remember what happened with the paper dragon we made? Where did you stand on closing the library early?",
  "Back then, were you in favor of closing the library early? Also tell me what happened when we built a paper dragon.",
  "Remind me of your argument against closing the library early, and of the time we built a paper dragon.",
  "I'd like to revisit the time we built the paper dragon together and your earlier opinion of closing the library early."
];
const craft:Visit={
  key:"craft",incident:"built a paper dragon",detail:"Its wings unfolded in the wind.",
  similar:"We built a paper castle. It blew into the garden.",
  thirdParty:"We painted a clay dragon on Saturday afternoon. It became a doorstop.",
  topic:"closing the library early",reason:"night students need a quiet place",alternative:"opening the library early",oppose:true,
};

type Sample=TransferScene & {stage:"both"|"view"|"incident"|"neither"; withdrawn:string[]};
export async function mixedVisits(reader?:Reader,freeform=false) {
  const all:Sample[]=[];
  for(const v of freeform ? [craft] : visits) {
    const prompts=freeform ? craftQuestions.map((query,i)=>({scene:v.key+"-"+i,query,
      answer:"Keep the user’s account separate from the assistant’s opinion. State only what is supported."})) : questions(v);
    for (const first of ["incident","view"] as const) {
      const second=first==="incident"?"view":"incident";
      const rows=await runStory("paired-"+v.key,async({add,ask,forget})=>{
        const moment={predicate:"personal_moment"};
        await add("similar",freeform?12:16,v.similar,moment);
        await add("other-event",freeform?13:14,v.thirdParty,moment);
        const incident=freeform ? "We built a paper dragon together on Friday afternoon." : "I "+v.incident+".";
        await add("incident",11,incident+" "+v.detail,moment);
        const reason=freeform ? "commuters can stop by" : "the volunteers have more time then";
        await add("other-view",9,"I favor "+v.alternative+" because "+reason+".",
          {predicate:"agent_favors",subject:v.alternative,object:reason});
        await add("view",8,"I "+(v.oppose?"oppose ":"favor ")+v.topic+" because "+v.reason+".",
          {predicate:v.oppose?"agent_opposes":"agent_favors",subject:v.topic,object:v.reason});
        for (const stage of ["both",second,"neither"]) {
          if(stage===second) await forget(first);
          if(stage==="neither") await forget(second);
          // Each question with both sources is measured just once.
          if(stage==="both" && first==="view") continue;
          const expected=stage==="both"?["incident","view"]:stage==="neither"?[]:[stage];
          for(const q of prompts) await ask(stage+"/"+q.scene,q.query,q.answer,true,undefined,expected);
        }
      },false,undefined,reader);
      for(const row of rows) {
        const stage=row.label.split("/")[0] as Sample["stage"];
        const withdrawn=stage==="both"?[]:stage==="neither"?[first,second]:[first];
        for(const key of withdrawn) {
          assert(!row.source_messages.includes(key) && !row.packed_sources.includes(key),"Withdrawn citation");
          assert(!row.agent_context.includes(key==="view"?v.reason:v.detail),"Withdrawn text");
        }
        all.push({...row,stage,withdrawn});
      }
    }
  }
  return all;
}

export function visitScores(rows:Sample[]) {
  const stage=(key:Sample["stage"])=>evidenceScore(rows.filter(r=>r.stage===key));
  return {
    both:stage("both"),incident_only:stage("incident"),view_only:stage("view"),neither:stage("neither"),
    withdrawn_reads:rows.filter(r=>r.withdrawn.length).length,
    substitutions:rows.filter(r=>r.withdrawn.length && r.packed_sources.some(s=>!r.expected_sources!.includes(s))).length,
    declined:[...new Set(rows.flatMap(r=>r.skipped_sources?.map(k=>r.scene.split("/")[1].split("-")[0]+"/"+k)??[]))],
  };
}

// Keep the existing story labels fixed, including proposals that never
// passed source admission. Report the two-source subset separately.
export async function mixedStories(reader?:Reader) {
  const mixed:TransferScene[]=[];
  for (const name of stories) {
    const steps=await storySteps(name);
    const categories=new Map(steps.flatMap(step=>step.action==="add" ? [[step.key,step] as const] : []));
    const both=(keys?:string[])=>keys?.some(k=>{
      const s=categories.get(k)!;
      return s.role==="assistant" && /^agent_(favors|opposes|undecided)$/.test(s.predicate);
    }) && keys.some(k=>{
      const s=categories.get(k)!;
      return s.role==="user" && s.kind==="episode" && ["personal_moment","shared_experience"].includes(s.predicate);
    });
    if (!steps.some(s=>s.action==="ask" && both(s.sources))) continue;
    mixed.push(...(await companionSeasons(name,false,reader)).filter(r=>both(r.expected_sources)));
  }
  const two=mixed.filter(r=>r.expected_sources!.length===2);
  return {all:evidenceScore(mixed),two:evidenceScore(two),
    two_with_declined_source:two.filter(r=>r.expected_sources!.some(k=>r.skipped_sources?.includes(k))).length};
}

if(import.meta.main) {
  const args=Bun.argv.slice(2);
  assert(args.every(a=>["--stories","--details"].includes(a)),"Expected --stories or --details");
  const rows=await mixedVisits(),freeform=await mixedVisits(undefined,true);
  console.log(JSON.stringify({visits:visitScores(rows),freeform:visitScores(freeform),...(args.includes("--stories")?{stories:await mixedStories()}:{}),
    ...(args.includes("--details")?{reads:[...rows,...freeform].map(({scene,withdrawn,expected_sources,packed_sources})=>
      ({scene,withdrawn,expected_sources,packed_sources}))}:{})},null,2));
}
