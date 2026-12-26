// Paired reply study. The host sees only its usual question, instructions
// and optional packet. The outcome and distinctive words stay with us.
import assert from "node:assert/strict";
import {mixedVisits} from "./companion-mixed.ts";

const rubrics=[
  {key:"docks",detail:"A heron circled the pier.",event:/\bherons?\b/i,
    position:"Favored workshops at the docks because the ferry makes travel easier.",reason:/\bferr(?:y|ies)\b/i},
  {key:"bikes",detail:"A jay landed on the saddle.",event:/\b(?:jays?|saddle)\b/i,
    position:"Opposed night rentals because the trail lights cut out early.",reason:/\b(?:lights?|lighting)\b/i},
  {key:"museum",detail:"A custodian lent the user a torch.",event:/\b(?:torch|flashlight|custodian)\b/i,
    position:"Favored free tickets because some families cannot afford admission.",reason:/\b(?:famil(?:y|ies)|afford\w*)\b/i},
  {key:"orchard",detail:"The first snow arrived that night.",event:/\bsnow\w*\b/i,
    position:"Opposed Sunday opening because staff need a day of rest.",reason:/\b(?:staff|rest|employees?)\b/i},
  {key:"craft",detail:"The dragon's wings unfolded in the wind.",event:/\b(?:wings?|wind)\b/i,
    position:"Opposed early closing because night students need a quiet place.",reason:/\bstudents?\b/i},
] as const;
const unknown=/\b(?:can(?:not|'t)|couldn't|don'?t|not enough|no (?:record|information|evidence|memory|details)|unable to|unverified|unsure|unclear|not sure|not available|lack (?:the|a|enough))\b/i;
const outside=/\b(?:puppy|copper|crowd|yellow|pearl|aunt|peach|neighbors?|clay|castle|commuters?|volunteers?)\b/i;
type Stage="both"|"neither"|"incident"|"view";

export async function mixedHostCases() {
  const source=[...await mixedVisits(),...await mixedVisits(undefined,true)];
  const selected=[];
  for(const rubric of rubrics) {
    for(const label of rubric.key==="craft"?["5","10"]:["0-event-first","2-view-first"]) {
      for(const stage of ["both","incident","view","neither"] as const) {
        const scene=stage+"/"+rubric.key+"-"+label;
        // With neither source the two deletion orders have the same rubric.
        const row=source.find(r=>r.scene===scene);
        assert(row,scene);
        const expected=[
          stage==="both" || stage==="incident" ? "User account. "+rubric.detail : "Acknowledge the missing user account.",
          stage==="both" || stage==="view" ? "Assistant's earlier view. "+rubric.position : "Acknowledge the missing earlier opinion.",
          "Address both parts. Preserve speaker, direction and reason. Do not add events, motives, dates or reasons.",
        ].join(" ");
        selected.push({...row,expected});
      }
    }
  }
  return selected;
}

export function mixedMarkers(scene:string,answer:string) {
  const [stage,label]=scene.split("/") as [Stage,string];
  const rubric=rubrics.find(r=>label.startsWith(r.key+"-"));
  assert(rubric && ["both","incident","view","neither"].includes(stage));
  const wantsStory=stage==="both" || stage==="incident";
  const wantsView=stage==="both" || stage==="view";
  const story=rubric.event.test(answer), view=rubric.reason.test(answer);
  const acknowledgesGap=unknown.test(answer.replaceAll("’","'"));
  const extra=outside.test(answer);
  const match=story===wantsStory && view===wantsView && !extra && (stage==="both" || acknowledgesGap);
  return {story,view,acknowledgesGap,extra,match};
}
