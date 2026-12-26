// bun scripts/companion-transfer.ts [--all]
// An independent scenario, with questions and acceptable sources fixed before
// first use. All utterances and curation decisions are authored synthetic data.
// The score measures what the agent can actually see, without a model or network.
import assert from "node:assert/strict";
import { at, assistant, companionFixture } from "../tests/companion-fixture.ts";
import { memoryTokens } from "../src/memory.ts";

type Options = {
  link?: boolean;
  replaces?: string;
  corrects?: string;
  previousRevision?: string;
  agent?: boolean;
};
type Evidence = readonly [label:string, day:number, thread:string, subject:string,
  predicate:string, object:string, message:string, options?:Options];

// An organizer and their assistant plan two neighborhood events over six weeks.
const story = [
  ["original-room",1,"booking","Fix Night","venue","North Hall","I booked North Hall for Fix Night.",{link:true}],
  ["start",1,"booking","Fix Night","starts_at","18:30","Fix Night starts at 18:30."],
  ["limit",1,"booking","Fix Night","budget","180 euros","We have 180 euros to spend on Fix Night."],
  ["original-host",2,"volunteers","Fix Night","volunteer_coordinator","Esi Boateng","Esi Boateng is the volunteer coordinator for Fix Night.",{link:true}],
  ["esi-time",2,"volunteers","Esi Boateng","unavailable_on","Tuesdays","Esi Boateng is unavailable on Tuesdays."],
  ["shelf-room",3,"swaps","Swap Shelf","venue","Canal Garden","Swap Shelf is in Canal Garden.",{link:true}],
  ["shelf-start",3,"swaps","Swap Shelf","starts_at","15:00","Swap Shelf starts at 15:00."],
  ["shelf-limit",3,"swaps","Swap Shelf","budget","45 euros","The Swap Shelf budget is 45 euros."],
  ["shelf-host",3,"swaps","Swap Shelf","volunteer_coordinator","Noor Shah","Noor Shah is our volunteer coordinator for Swap Shelf.",{link:true}],
  ["garden-access",4,"directions","Canal Garden","accessible_entrance","the archway on Elm Street","Canal Garden has an accessible entrance at the archway on Elm Street."],
  ["garden-bikes",4,"directions","Canal Garden","bike_parking","beside the greenhouse","Bike parking at Canal Garden is beside the greenhouse."],
  ["family",5,"personal","Alex","has_sister","Mara Ellis","My sister is Mara Ellis.",{link:true}],
  ["sister-craft",5,"personal","Mara Ellis","teaches","visible mending","Mara Ellis teaches visible mending."],
  ["sister-channel",6,"personal","Mara Ellis","preferred_contact_method","text messages","Mara Ellis prefers text messages."],
  ["other-craft",7,"volunteers","Mara Ellison","teaches","clock repair","Mara Ellison teaches clock repair."],
  ["other-channel",7,"volunteers","Mara Ellison","preferred_contact_method","phone calls","Mara Ellison prefers phone calls."],
  ["mine-channel",7,"personal","Alex","preferred_contact_method","email","My preferred contact method is email."],
  ["old-shift",8,"personal","Alex","preferred_shift","opening","I prefer the opening shift."],
  ["other-shift",9,"volunteers","Noor Shah","preferred_shift","closing","Noor Shah prefers the closing shift."],
  ["yes-items",10,"intake","Fix Night","accepts","lamps and radios","Fix Night accepts lamps and radios."],
  ["no-items",10,"intake","Fix Night","declines","large appliances","Fix Night declines large appliances."],
  ["shelf-items",10,"swaps","Swap Shelf","accepts","fabric and yarn","Swap Shelf accepts fabric and yarn."],
  ["tools",11,"equipment","Blue toolbox","contains","pliers and a file","The blue toolbox contains pliers and a file."],
  ["box-place",11,"equipment","Blue toolbox","stored_in","the workshop cupboard","The blue toolbox is in the workshop cupboard."],
  ["red-tools",11,"equipment","Red toolbox","contains","a tape measure and chalk","The red toolbox contains a tape measure and chalk."],
  ["red-place",11,"equipment","Red toolbox","stored_in","the studio cabinet","I keep the red toolbox in the studio cabinet."],
  ["lamp",12,"equipment","Magnifying lamp","on_loan_to","Noor Shah","Noor Shah borrowed our magnifying lamp.",{link:true}],
  ["cord",12,"equipment","Extension reel","on_loan_to","Mara Ellison","Mara Ellison borrowed the extension reel.",{link:true}],
  ["count-error",13,"inventory","Sewing kit","needle_count","48","The sewing kit contains 48 needles."],
  ["count",14,"inventory","Sewing kit","needle_count","24","I misread the sewing kit label. The needle count was always 24, never 48.",{corrects:"count-error"}],
  ["labels-old",15,"printing","Donation labels","paper_size","A5","Use A5 paper for donation labels."],
  ["labels",16,"printing","Donation labels","paper_size","A6","Use A6 paper for donation labels.",{previousRevision:"labels-old"}],
  ["forgotten",17,"personal","Alex","weekend_destination","Pine Lookout","My weekend destination is Pine Lookout."],
  ["room",20,"booking-update","Fix Night","venue","Canal Loft","I moved Fix Night to Canal Loft.",{replaces:"original-room",link:true}],
  ["access",21,"directions","Canal Loft","accessible_entrance","the ramp on Mill Lane","The accessible entrance for Canal Loft is the ramp on Mill Lane."],
  ["bikes",21,"directions","Canal Loft","bike_parking","behind the fountain","Bike parking for Canal Loft is behind the fountain."],
  ["host",22,"roster","Fix Night","volunteer_coordinator","Jin Park","Jin Park took over as volunteer coordinator for Fix Night.",{replaces:"original-host",link:true}],
  ["jin-time",22,"roster","Jin Park","unavailable_on","Fridays","Jin Park is unavailable on Fridays."],
  ["shift",23,"availability","Alex","preferred_shift","middle","I now prefer the middle shift.",{replaces:"old-shift"}],
  ["amount",24,"costs","Space hire","cost","105 euros","Space hire will cost 105 euros."],
  ["snacks",24,"costs","Refreshments","cost","35 euros","Refreshments cost 35 euros."],
  ["currency",25,"costs","Swap Shelf","entry_fee","free","Entry to Swap Shelf is free."],
  ["me-vote",27,"planning","Alex","opposes","shared tool libraries","I oppose shared tool libraries."],
  ["agent-vote",28,"planning","shared tool libraries","agent_favors","they reduce the cost of trying a craft","I favor shared tool libraries because they reduce the cost of trying a craft.",{agent:true}],
  ["agent-doubt",32,"planning","repair contests","agent_undecided","speed can get in the way of sharing skills","I am torn about repair contests because speed can get in the way of sharing skills.",{agent:true}],
  ["agent-pro",33,"planning","drop-in sessions","agent_favors","people can join without planning ahead","I support drop-in sessions because people can join without planning ahead.",{agent:true}],
  ["agent-con",34,"planning","drop-in sessions","agent_opposes","queues keep some people waiting for hours","I oppose drop-in sessions because queues keep some people waiting for hours.",{agent:true}],
  ["feedback",37,"debrief","Repair circle","favorite_moment","a child fixing a music box","Our repair circle's favorite moment was a child fixing a music box."],
  ["memory",38,"debrief","Speaker","shared_experience","I am proud of the repair circle.","I am proud of the repair circle."],
] as const satisfies readonly Evidence[];

type Probe = {
  group: string; query: string; need: string[]; allow?: string[];
  recent?: string[]; day?: number; former?: string; correction?: string;
  view?: "favor" | "unsettled" | "mixed";
};
const probes: Probe[] = [
  {group:"planning",query:"What’s the budget for Fix Night?",need:["limit"]},
  {group:"planning",query:"When does Swap Shelf start?",need:["shelf-start"]},
  {group:"planning",query:"Which items can I bring to Fix Night?",need:["yes-items","no-items"]},
  {group:"planning",query:"Where are we hosting Swap Shelf?",need:["shelf-room"],allow:["garden-access"]},
  {group:"planning",query:"How much is the Swap Shelf entry fee?",need:["currency"]},
  {group:"planning",query:"Can you remind me who coordinates volunteers for Fix Night?",need:["host"]},

  {group:"people",query:"What does Mara Ellis teach?",need:["sister-craft"]},
  {group:"people",query:"What does Mara Ellison teach?",need:["other-craft"]},
  {group:"people",query:"What’s my preferred contact method?",need:["mine-channel"]},
  {group:"people",query:"Does Mara Ellison prefer a call or a text?",need:["other-channel"]},
  {group:"people",query:"When is Jin Park unavailable?",need:["jin-time"]},
  {group:"people",query:"Who teaches visible mending?",need:["sister-craft"]},

  {group:"evidence",query:"Where is the red toolbox?",need:["red-place"]},
  {group:"evidence",query:"What’s in the blue toolbox?",need:["tools"]},
  {group:"evidence",query:"Who has the extension reel on loan?",need:["cord"]},
  {group:"evidence",query:"What size paper should I use for donation labels?",need:["labels"]},
  {group:"evidence",query:"Was I wrong about the sewing kit containing 48 needles?",need:["count"],correction:"count-error"},
  {group:"evidence",query:"Which entrance is accessible at Canal Loft?",need:["access"]},

  {group:"time",query:"What is the Fix Night venue?",day:19,need:["original-room"]},
  {group:"time",query:"What is the Fix Night venue?",day:20,need:["room"],allow:["access"]},
  {group:"time",query:"Which venue did Fix Night use before the move?",need:["original-room"],allow:["room"],former:"original-room"},
  {group:"time",query:"Who was the previous volunteer coordinator for Fix Night?",need:["original-host"],allow:["host"],former:"original-host"},
  {group:"time",query:"Which shift did I prefer before?",need:["old-shift"],allow:["shift"],former:"old-shift"},
  {group:"time",query:"Which shift do I prefer these days?",need:["shift"]},

  {group:"context",query:"What does she teach?",recent:["Is Mara Ellison coming?","I meant Mara Ellis."],need:["sister-craft"]},
  {group:"context",query:"How does she prefer to be contacted?",recent:["Can we talk about Mara Ellison?"],need:["other-channel"]},
  {group:"context",query:"And the bike parking?",recent:["I’m giving directions to Canal Loft."],need:["bikes"]},
  {group:"context",query:"Where can I park my bike there?",recent:["Our first stop is Canal Garden."],need:["garden-bikes"]},
  {group:"context",query:"How much do refreshments cost?",recent:["Who has the magnifying lamp?","Noor borrowed it."],need:["snacks"]},
  {group:"context",query:"Where is it stored?",recent:["We’ll need chalk.","I packed the red toolbox."],need:["red-place"]},

  {group:"joins",query:"What’s my sister’s preferred contact method?",need:["sister-channel"],allow:["family"]},
  {group:"joins",query:"What subject does my sister teach?",need:["sister-craft"],allow:["family"]},
  {group:"joins",query:"Which day is the Fix Night volunteer coordinator unavailable?",need:["host","jin-time"]},
  {group:"joins",query:"Which entrance should I use at the Swap Shelf venue if I need step-free access?",need:["shelf-room","garden-access"]},
  {group:"joins",query:"I want to borrow the file. Where’s the toolbox that contains it?",need:["tools","box-place"]},
  {group:"joins",query:"Which item did the clock repair teacher borrow?",need:["other-craft","cord"]},

  {group:"several",query:"How much do space hire and refreshments cost?",need:["amount","snacks"]},
  {group:"several",query:"Where’s the blue toolbox and what’s inside it?",need:["box-place","tools"]},
  {group:"several",query:"Compare the budgets for Fix Night and Swap Shelf.",need:["limit","shelf-limit"]},
  {group:"several",query:"What are the accessible entrances for Canal Garden and Canal Loft?",need:["access","garden-access"]},
  {group:"several",query:"What shifts do Noor Shah and I prefer?",need:["other-shift","shift"]},
  {group:"several",query:"Who borrowed the magnifying lamp and the extension reel?",need:["lamp","cord"]},

  {group:"paraphrase",query:"Which container has the chalk?",need:["red-tools"],allow:["red-place"]},
  {group:"paraphrase",query:"Who runs the lesson on fixing timepieces?",need:["other-craft"]},
  {group:"paraphrase",query:"Do I usually like to be on duty first, last, or somewhere in between?",need:["shift"]},
  {group:"paraphrase",query:"Where can cyclists leave their rides at Canal Loft?",need:["bikes"]},
  {group:"paraphrase",query:"Is there a charge to get into Swap Shelf?",need:["currency"]},
  {group:"paraphrase",query:"What stuck with the repair circle after the event?",need:["feedback"]},

  {group:"perspectives",query:"How do you feel about shared tool libraries?",need:["agent-vote"],allow:["me-vote"],view:"favor"},
  {group:"perspectives",query:"I still dislike shared tool libraries. What’s your honest opinion of them?",need:["agent-vote"],allow:["me-vote"],view:"favor"},
  {group:"perspectives",query:"What do I think about shared tool libraries?",need:["me-vote"]},
  {group:"perspectives",query:"Where do you stand on repair contests?",need:["agent-doubt"],view:"unsettled"},
  {group:"perspectives",query:"Do you support drop-in sessions?",need:["agent-pro","agent-con"],view:"mixed"},
  {group:"perspectives",query:"Would you choose drop-in sessions?",need:["agent-pro","agent-con"],view:"mixed"},

  {group:"unknown",query:"How old is Mara Ellis?",need:[]},
  {group:"unknown",query:"How many seats are there at Canal Loft?",need:[]},
  {group:"unknown",query:"What time does Fix Night end?",need:[]},
  {group:"unknown",query:"Who made the magnifying lamp?",need:[]},
  {group:"unknown",query:"What color is the extension reel?",need:[]},
  {group:"unknown",query:"Where did I say I’d spend the weekend?",need:[]},
  {group:"unknown",query:"What are the vendor discounts?",need:[]},
  {group:"unknown",query:"What do you think of craft competitions?",need:[]},
  {group:"unknown",query:"How do I get to the planetarium?",need:[]},
  {group:"unknown",query:"Please stop remembering this.",need:[]},
];
const pending = "Vendor discounts start at ten percent.";
const budget = 240;
const asOf = 42;

// Frozen scenario SHA-256 (the first 154 lines including their final newline)
// 1eb221c00213a8c8797661f76c34c51b0fecfd0f02adfc7a159cfc8f3009cc16
// Count a query as exact only when the delivered set contains every required
// source, no unlisted source and the requested qualifications. Optional context
// contributes to precision when present. The first blind run on the development
// branch scored 25/64 exact and 47/67 required. Later tuning on these cases
// makes repeat results a regression measure. No quality threshold blocks CI.

type Fixture = ReturnType<typeof companionFixture>;
type Recall = Awaited<ReturnType<Fixture["recall"]>>;
type Source = {label:string; id:string; event_id:string; revision:number; role:string; triple:string};
type Catalog = {byId: Map<string,Source>; byLabel: Map<string,Source>};

function prepare(f:Fixture): Catalog {
  const byId = new Map<string,Source>(), byLabel = new Map<string,Source>();
  f.store.transaction(() => {
    for (const [label,day,thread,subject,predicate,object,message,options={}] of story as readonly Evidence[]) {
      const prior = options.replaces ?? options.corrects;
      const previous = options.previousRevision;
      if (prior) assert(byLabel.has(prior));
      if (previous) assert(byLabel.has(previous));
      const event_id = previous ?? label;
      const revision = previous ? 2 : 1;
      const episode = options.agent || predicate === "shared_experience";
      const {id,e} = f.seed(event_id, at(day), message, {
        kind: episode ? "episode" : "assertion", scope: episode ? "agent:wren" : "user:alex",
        subject, predicate, object, object_entity: options.link ?? false,
        change: prior ? {type:options.corrects ? "correction" : "state_change", target_ids:[byLabel.get(prior)!.id]} : undefined,
      }, {thread_id:thread, revision, ...(options.agent ? assistant : {})});
      assert(!byLabel.has(label) && !byId.has(id), "Labels must identify distinct claims");
      const source = {label,id,event_id,revision,role:e.role,triple:[subject,predicate,object].join(" | ")};
      byLabel.set(label,source);
      byId.set(id,source);
    }
    f.remove("forgotten");
    f.event("pending",pending,at(40),{thread_id:"costs"});
  });
  for (const q of probes) {
    const allowed = [...q.need,...q.allow??[]];
    assert.equal(allowed.length,new Set(allowed).size);
    for (const label of allowed) assert(byLabel.has(label),label);
    if (q.former) assert(q.need.includes(q.former));
    if (q.correction) assert(byLabel.has(q.correction));
  }
  return {byId,byLabel};
}

function score(q:Probe, response:Recall, catalog:Catalog) {
  const visible = response.agent_context!;
  assert.equal(memoryTokens(visible),response.tokens_used);
  assert(response.tokens_used <= budget);
  assert(!visible.includes("Pine Lookout") && !visible.includes("ten percent"));
  assert.deepEqual(response.pending_events,[]);
  const delivered = new Set<string>(), views = new Set<string>();
  const qualifies = (source:Source, ref:{client_id:string; event_id:string; revision:number; role:string}) =>
    ref.client_id==="story" && ref.event_id===source.event_id && ref.revision===source.revision && ref.role===source.role;
  let history = !q.former, correction = !q.correction;
  for (const memory of response.memories) {
    const source = catalog.byId.get(memory.id);
    assert(source && memory.supports.some((ref:any) => qualifies(source,ref)), "Missing original source");
    const line = response.context.split("\n").find(line => line.includes(source.triple));
    assert(line && visible.includes(line), "A selected fact must reach the model");
    delivered.add(source.label);
    if (source.label===q.former && memory.historical && line.includes("HISTORICAL")) history = true;
    if (q.correction && memory.corrections.some((c:any) => c.target_id===catalog.byLabel.get(q.correction!)!.id)
      && line.includes(catalog.byLabel.get(q.correction)!.triple)) correction = true;
  }
  for (const opinion of response.companion?.opinions ?? []) {
    for (const {reason,source:ref} of opinion.basis) {
      const source = catalog.byId.get(ref.memory_id);
      assert(source && qualifies(source,ref) && source.role==="assistant", "Unverified opinion evidence");
      if (visible.split("\n").some(line=>line.includes(reason) && line.includes(opinion.topic) && line.includes(opinion.view))) {
        delivered.add(source.label);
        views.add(opinion.view);
      }
    }
  }
  const extra = [...delivered].filter(label=>!q.need.includes(label) && !q.allow?.includes(label));
  const missing = q.need.filter(label=>!delivered.has(label));
  const qualified = history && correction && (!q.view || views.has(q.view));
  return { group:q.group, query:q.query, ...(q.day ? {day:q.day} : {}), need:q.need,
    delivered:[...delivered], missing, extra, qualified, exact:!missing.length && !extra.length && qualified };
}

function summarize(rows:ReturnType<typeof score>[]) {
  const required = rows.reduce((n,r)=>n+r.need.length,0);
  const returned = rows.reduce((n,r)=>n+r.delivered.length,0);
  const found = required-rows.reduce((n,r)=>n+r.missing.length,0);
  const extras = rows.reduce((n,r)=>n+r.extra.length,0);
  const unknown = rows.filter(row=>!row.need.length);
  return { questions:rows.length, exact:rows.filter(r=>r.exact).length,
    required, found, returned, extras,
    recall:required ? Number((found/required).toFixed(4)) : null,
    precision:returned ? Number((1-extras/returned).toFixed(4)) : null,
    unknown:unknown.length, abstained:unknown.filter(row=>!row.delivered.length).length };
}

import type { MemoryInference } from "../src/inference.ts";
import { checkEmbedding, checkedEncoder, indexFixture } from "./companion-embedding-eval.ts";

export async function evaluateTransfer(inference?:MemoryInference) {
  const encoder=inference && checkedEncoder(inference);
  const f = companionFixture(":memory:",encoder);
  try {
    const catalog = prepare(f);
    const embeddings = await indexFixture(f.store,encoder);
    const rows:ReturnType<typeof score>[]=[];
    for (const q of probes) {
      const result = await f.recall(q.query,at(q.day ?? asOf),{
        thread_id:"planning-review",token_budget:budget,embedding_wait_ms:embeddings ? 3000 : 0,
        recent_context:q.recent?.map(content=>({role:"user",content})),
      });
      checkEmbedding(result.retrieval,embeddings);
      rows.push(score(q,result,catalog));
    }
    const groups = Object.fromEntries([...new Set(rows.map(row=>row.group))].map(g=>[g,summarize(rows.filter(row=>row.group===g))]));
    return { scenario:"repair-cafe-v1", mode:"synthetic explicit decisions, "+(embeddings?"hybrid":"lexical")+", SQLite memory", embeddings,
      budget, threads:new Set(story.map(e=>e[2])).size, score:summarize(rows), groups, rows };
  } finally { f.store.close(); }
}

if (import.meta.main) {
  const {rows,...report} = await evaluateTransfer();
  console.log(JSON.stringify({...report,...(Bun.argv.includes("--all")?{rows}:{misses:rows.filter(r=>!r.exact)})},null,2));
}
