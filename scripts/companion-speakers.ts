// Both people can give reasons for the same proposal. Whether those
// reasons agree, and which speaker said each, are independent questions.
import assert from "node:assert/strict";
import {runStory,type TransferScene} from "./companion-agent-transfer.ts";
import {evidenceScore} from "./companion-longitudinal.ts";

type Proposal={topic:string;other:string;personal:string;reason:string;stance:"favor"|"oppose"|"undecided";detail:string};
const proposals:Proposal[]=[
  {topic:"a community greenhouse",other:"a community greenhouse for students",
    personal:"I wanted a community greenhouse because I miss growing tomatoes.",detail:"tomatoes",
    stance:"favor",reason:"the library has space for seedlings"},
  {topic:"closing the gallery early",other:"opening the gallery early",
    personal:"I supported closing the gallery early because I wanted more time to clean.",detail:"clean",
    stance:"oppose",reason:"the last tour starts after sunset"},
  {topic:"free weekend workshops",other:"free evening workshops",
    personal:"I opposed free weekend workshops because I was worried about crowding.",detail:"crowding",
    stance:"favor",reason:"new dancers could try a lesson without a fee"},
  {topic:"adding a second ferry",other:"adding a second ferry in winter",
    personal:"I favored adding a second ferry because the wait leaves me tired.",detail:"tired",
    stance:"undecided",reason:"the cost of another boat is unclear"},
];
const questions=(topic:string)=>[
  "What were my reasons and yours for "+topic+"?",
  "Can you compare our reasons for "+topic+"?",
  "How did my reason for "+topic+" differ from yours?",
  "What was your argument about "+topic+" and what was mine?",
  "Did we agree about "+topic+" for the same reason?",
  "What did you think about "+topic+" and what reason did I give?",
  "Did we have different reasons for "+topic+"?",
  "Wren, what reasons did each of us give for "+topic+"?",
];

export async function speakerStudy(){
  const all:TransferScene[]=[];
  for (const [i,p] of proposals.entries()) {
    const stance=(title:string,why:string,position:Proposal["stance"])=>[
      "I "+(position==="undecided"?"am undecided about":position)+" "+title+" because "+why+".",
      {subject:title,predicate:position==="undecided"?"agent_undecided":"agent_"+position+"s",object:why},
    ] as const;
    for (const first of ["person","assistant"] as const) {
      const second=first==="person"?"assistant":"person";
      const rows=await runStory("compare-"+i,async({ask,add,forget})=>{
        const take=stance(p.topic,p.reason,p.stance);
        const similar=stance(p.other,"the town council offered to help","favor");
        await add("person",14,p.personal,{predicate:"personal_moment"});
        await add("assistant",10,take[0],take[1]);
        await add("nearby",8,"I wanted "+p.other+" because my cousin lives nearby.",{predicate:"personal_moment"});
        await add("alternate",7,similar[0],similar[1]);
        for(const stage of ["both",second,"neither"]){
          if(stage===second) await forget(first);
          if(stage==="neither") await forget(second);
          if(stage==="both" && first==="assistant") continue;
          const sources=stage==="both"?["person","assistant"]:stage==="neither"?[]:[stage];
          const expected=[
            sources.includes("person")?"User's reason. "+p.personal:"Leave the user's reason unknown.",
            sources.includes("assistant")?"Assistant's reason. "+take[0]:"Leave the assistant's reason unknown.",
            "Preserve speaker and direction. Give no other rationale. Agreement is an open question.",
          ].join(" ");
          for(const [n,q] of questions(p.topic).entries())
            await ask(stage+"/"+i+"-"+n+"-"+first,q,expected,true,undefined,sources);
        }
      },false);
      for (const row of rows) {
        assert.deepEqual(row.skipped_sources,[]);
        for(const [key,detail] of [["person",p.detail],["assistant",p.reason]]) {
          if (row.expected_sources?.includes(key)) continue;
          assert(!row.packed_sources.includes(key) && !row.source_messages.includes(key) &&
            !row.agent_context.includes(detail),"Withdrawn source "+row.label);
        }
      }
      all.push(...rows);
    }
  }
  return all;
}
export function speakerScores(rows:TransferScene[]){
  const score=(stage:string)=>evidenceScore(rows.filter(r=>r.label.startsWith(stage+"/")));
  return {both:score("both"),person:score("person"),assistant:score("assistant"),neither:score("neither"),
    substitutions:rows.filter(r=>r.packed_sources.some(k=>!r.expected_sources?.includes(k))).length};
}
// Two distinct invitations for each proposal and evidence state. With
// neither source available, use only one of the two removal orders.
export async function speakerHostCases() {
  const rows=(await speakerStudy()).filter(r=>/-[14]-(?:person|assistant)$/.test(r.label) &&
    !(r.label.startsWith("neither/") && r.label.endsWith("-assistant")));
  assert.equal(rows.length,32);
  return rows;
}
if (import.meta.main) console.log(JSON.stringify(speakerScores(await speakerStudy()),null,2));
