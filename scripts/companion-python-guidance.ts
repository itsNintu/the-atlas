// Build the single-file Python adapter from local, fixed TypeScript choices.
// No host, endpoint, filesystem fixtures or live packets participate.
import { pairedReasonSources, pairedReasonGuidance, pairedHistoryGuidance, occasionUpdate, occasionGuidance, projectGuidance, mixedGuidance, practicalGuidance, taskGuidance, draftPatterns, privacyPatterns, privacyNotice, curiosityGuidance, disclosureGuidance, timeGuidance, judgmentCues, judgmentGuidance, statementGuidance, statementSides, personalWords, reactionPhrases, reactionWording, practiceSteps, practiceWording, cooperationGaps, accountSignals, accountWords, accountLead, accountTemplate, accountGap, accountRepair, accountIntroductions, atlasCompanionInstructions, atlasReplyStyles, atlasSupportStyles, atlasSupportQuestions, isAtlasSupportQuestion, atlasPersonalStyles, isAtlasPersonalStyle, atlasTurnInstructions, checkInBalance, checkInPhrases, checkInSingle, checkInVocabulary, connectionChecks, connectionPrompt, physicalSafety, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { cueKinds } from "../src/companion-cues.ts";
import { companionState } from "../src/companion-state.ts";

const file=Bun.file(new URL("../plugins/atlas-companion/atlas_companion.py",import.meta.url));
const choices=(keys:readonly string[], select:(key:string)=>string) =>
  Object.fromEntries(keys.map(key=>[key,select(key)]));
const empty=companionState({experiences:[],positions:[],principles:[],bounded:false},
  {cues:[],intent:"ordinary",direct:false},"2026-01-01T00:00:00Z");
export const examplePacket=(posture:string, response={}, state={}, packet={}):AtlasPacket=>({
  recall_id:"example", token_budget:300, tokens_used:1, agent_context:"cue", context:"", memories:[],
  retrieval:{semantic_status:"lexical_only",embedding_cache:"not_requested",conversation_scope:"agent"},
  companion:{...empty,opinions:[],reflection:null,...state,
    response:{posture,tone:"",included:true,milestones_included:false,opinions_included:0,principles_included:0,...response}}, ...packet,
});
const guide=(...args:Parameters<typeof examplePacket>)=>atlasTurnInstructions(examplePacket(...args));

const past=(signals:string[],stated=false)=>guide("connect",{milestones_included:!!signals.length},
  {reflection:{focus:"reminiscence",observations:signals.map(s=>({source:{role:"user"},signals:[s],stated}))}});
// The client has a closed vocabulary. Reuse its exact wording for each cue
// without storing a separate full sentence for every ordered pair.
const template=past(["pride"]).replace("proud","{}");
const [start,end]=template.split("{}");
if (!start || !end) throw Error("Check past feeling template");
const feelings=choices(cueKinds.filter(key=>past([key])!==past(["unknown"])),key=>{
  const answer=past([key]);
  if (!answer.startsWith(start) || !answer.endsWith(end)) throw Error("Check past feeling wording");
  return answer.slice(start.length,-end.length);
});

const account=(via:string)=>({via,source:{role:"user"}});
const reply={role:"assistant",memory_id:"view",event_id:"example",client_id:"demo",revision:1,occurred_at:"2026-01-01T00:00:00Z"};
const restricted=companionState({experiences:[],positions:[],principles:[],bounded:false},
  {cues:["boundary"],intent:"control",direct:true},empty.as_of);
const phrases={
  paired_history:pairedHistoryGuidance,
  paired_reasons:pairedReasonGuidance, pairedReasonSources,
  mixedGuidance, practicalGuidance, taskGuidance, draftPatterns, privacyPatterns, privacyNotice, curiosityGuidance, disclosureGuidance, timeGuidance,
  personalWords, reactionPhrases, reactionWording, practiceSteps, practiceWording, cooperationGaps,
  accountSignals, accountWords, accountLead, accountTemplate, accountGap, accountRepair, accountIntroductions,
  connectionChecks, connection:{prompt:connectionPrompt},
  physicalSafety, project:projectGuidance, occasion:occasionGuidance, occasion_update:occasionUpdate, statement_history:statementGuidance, statementSides, judgmentCues, judgment:judgmentGuidance,
  checkInBalance, checkInPhrases, checkInSingle, checkInVocabulary,
  posture:choices([...atlasReplyStyles,"source_check"].filter(p=>guide(p)),p=>guide(p)),
  caution:choices(["quiet_contact","driving","not_driving","sharing"],caution=>
    guide(caution==="sharing" ? "respect_boundary" : "safety",{},{turn:{caution}})),
  current_request:choices(["decline","dissent","leave","support","reprisal",
    "pause","reply","return","limit","past","draft","edit","other","companion","mortality","farewell","feelings","absence","obligation",
    "memory_loss","future_memory","identity","anger","resentment","reconciliation","trust","affection"],current_request=>
    guide("respect_boundary",{current_request,tone:"cue"},restricted,
      {agent_context:"Companion simulation | cue",retrieval:{history_withheld:true}})),
  lookup:choices(["erase","settings"],lookup_only=>guide("respect_boundary",{lookup_only})),
  care:choices(["retaliation","obligation","independence","professional_support","exclusivity","jealousy","absence","anger","resentment","reconciliation","trust","affection"],concern=>guide("care",{concern})),
  comfort:{personal_loss:guide("comfort",{concern:"personal_loss"})},
  celebration:choices(["gentle","familiar","playful"],celebration=>guide("celebrate",{celebration})),
  greeting:choices(["quiet","warm","playful"],greeting=>guide("connect",{greeting})),
  ending:choices(["mild","strong","reflective","reflective_mild","reflective_strong"],ending=>
    guide("reflect",{ending,tone:"cue"},{turn:{direct:true,reflection_subject:"companion"},grounding:{sources:[reply]}},
      {agent_context:"Companion simulation | cue"})),
  support:choices(["requested","tentative","harm","friendship"],comfort=>guide("comfort",{},{turn:{comfort}})),
  reflect:choices(["memory_loss","future_memory","identity"],concern=>guide("reflect",{concern})),
  subject:choices(["change","mortality","farewell","companion"],reflection_subject=>guide("reflect",{},{turn:{reflection_subject}})),
  part:choices(["1","2"],slot=>guide("recollect",{},{recollections:[{...account("event"),question:Number(slot)}]})),
  recollect:choices(["event","association","prior_choice","current_choice","preference","personal_report","excerpt"],via=>guide("recollect",{},{recollections:[account(via)]})),
  reconsider:choices(["conditions","premise"],reconsider=>guide("independent_view",{reconsider,opinions_included:1},
    {opinions:[{basis:[{source:{role:"assistant"},reason:"example"}]}]})),
  view:{
    missing:guide("independent_view",{unverified_view:true}),
    opinion:guide("independent_view",{opinions_included:1},{opinions:[{related:false}]}),
    related:guide("independent_view",{opinions_included:1},{opinions:[{related:true}]}),
    earlier:guide("independent_view",{opinions_included:1},{opinions:[{related:false}],earlier_opinions:[{}]}),
    principle:guide("independent_view",{principles_included:1},{principles:[{confidence:1}]}),
    linked:guide("independent_view",{principles_included:1},{principles:[{confidence:1}],recollections:[account("event")]}),
  },
  special:{
    assistant_statement:guide("source_check",{},{verification:{target:"assistant_statement",status:"unverified",sources:[]}}),
    assistant_paraphrase:guide("source_check",{opinions_included:1},{
      verification:{target:"assistant_statement",status:"related_source",sources:[reply]},
      opinions:[{topic:"night trains",disputed:false,basis:[{side:"for",reason:"they save time",source:reply}]}]}),
    clarify_occasion:choices(["past","update"],clarify_occasion=>
      guide("task",{included:false,unverified_recall:true,clarify_occasion},{},{agent_context:"",tokens_used:0})),
    clarify_project:guide("task",{included:false,unverified_recall:true,clarify_project:true},{},{agent_context:"",tokens_used:0}),
    missing:guide("task",{included:false,unverified_recall:true},{},{agent_context:"",tokens_used:0}),
    notes:guide("task",{included:false,personal_notes:true},{},{context:"note",agent_context:"note",memories:[{id:"note",scope:"agent:example"}]}),
    prompted:guide("reflect",{style_source:"host"}),
    future_account:guide("reflect",{concern:"future_memory"},{recollections:[account("event")]}),
    paired_account:guide("reflect",{concern:"memory_loss"},{recollections:[account("event")]}),
    familiar:guide("care",{familiar_contact:true}),
    listen_now:guide("listen",{support_choice:"company"}),
    ideas_now:guide("advise",{support_choice:"suggestions"}),
    welcome:guide("connect",{prior_visits:[1,2,3].map(i=>({role:"user",memory_id:"visit"+i}))}),
    check_in:guide("connect",{},{reflection:{focus:"check_in"}}),
    feeling:guide("connect",{},{reflection:{focus:"check_in",feelings:[{name:"joy",level:"present"}]}}),
    self_description:guide("connect",{},{reflection:{focus:"self_description"}}),
    adaptation:guide("connect",{milestones_included:true},{reflection:{focus:"adaptation"}}),
    no_change:guide("connect",{},{reflection:{focus:"adaptation"}}),
    dates:guide("connect",{milestones_included:true},{reflection:{focus:"relationship",dates_only:true}}),
    no_dates:guide("connect",{},{reflection:{focus:"relationship",dates_only:true}}),
    no_history:guide("connect",{},{reflection:{focus:"relationship"}}),
    closeness:guide("connect",{milestones_included:true},{reflection:{focus:"relationship",inquiry:"closeness"}}),
    disagreement:guide("connect",{milestones_included:true},{reflection:{focus:"relationship",inquiry:"disagreement"}}),
    sequence:guide("connect",{milestones_included:true}),
  },
  past:{
    missing:past([]), general:past(["unknown"]), implied:template,
    reported:past(["pride"],true).replace("proud","{}"),
    pair:past(["pride","anxiety"]).replace("proud","{}").replace("anxious","{}"),
  },
  feelings,
  both:choices(["open","present","gentle","patient","candid","tentative","deescalate"],acknowledge_both=>
    guide("mixed",{acknowledge_both},{turn:{contrasting:true}})),
  support_questions:atlasSupportQuestions,
  personal_styles:atlasPersonalStyles,
  preference:choices(atlasSupportStyles,style=>guide(isAtlasSupportQuestion(style)?"ask_first":isAtlasPersonalStyle(style)?"personalize":"advise",
      {preference:{style,source:{role:"user"}}})),
};

export async function pythonGuidance(write=false) {
  if (Object.values(phrases.current_request).some(text=>text===phrases.posture.respect_boundary))
    throw Error("Missing a current request choice");
  if (Object.values(phrases).some(group=>Object.values(group).some(text=>!text)))
    throw Error("Missing a fixed Python guidance choice");
  const source=await file.text();
  const block=/^INSTRUCTIONS = .*\n_GUIDANCE = \{[\s\S]*?^\}/m;
  if (!block.test(source)) throw Error("Missing Python guidance table");
  const updated=source.replace(block,()=>"INSTRUCTIONS = "+JSON.stringify(atlasCompanionInstructions)+
    "\n_GUIDANCE = "+JSON.stringify(phrases,null,4));
  if (write && source!==updated) await Bun.write(file,updated);
  return source===updated;
}
if (import.meta.main) await pythonGuidance(true);
