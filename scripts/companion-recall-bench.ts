// bun scripts/companion-recall-bench.ts [distractors=640] [warmRounds=25] [tokenCap=300]
// Synthetic end-to-end selection on actual SQLite and Memory.recall. The
// decisions are explicit labels, so this measures retrieval, not extraction.
import assert from "node:assert/strict";
import { at, assistant, companionFixture } from "../tests/companion-fixture.ts";
import { memoryTokens } from "../src/memory.ts";
import type { Decision, MemoryInference } from "../src/inference.ts";
import { checkEmbedding, checkedEncoder, indexFixture } from "./companion-embedding-eval.ts";
import type { Citation } from "../src/companion-evidence.ts";

type Question = {
  id: string;
  query: string;
  // Each label refers to one source-supported memory. Leave empty when
  // nothing in the graph answers the question. A relationship edge or a
  // companion's own reasons may supply useful optional context.
  need: string[];
  allow?: string[];
  recent?: string[];
  day?: number;
  first?: boolean;
  budget?: number;
  view?: "favor" | "oppose" | "mixed" | "unsettled" | "absent";
  historical?: string;
  correction?: string;
};

// Written before running the benchmark. These labels do not depend on ranks,
// timestamps assigned by SQLite, available budgets, or the size of the corpus.
const baseline: Question[] = [
  { id:"key", query:"Where is the spare key?", need:["key"] },
  { id:"opening", query:"Where is the spare key?", need:["key"], first:true, budget:34 },
  { id:"self-birth", query:"When is my birthday?", need:["birthday"] },
  { id:"self-coffee", query:"Do I like coffee?", need:["coffee"] },
  { id:"self-album", query:"What is my favorite album?", need:["album"] },
  { id:"self-allergy", query:"What am I allergic to?", need:["allergy"] },
  { id:"self-occupation", query:"Where do I work?", need:["job"] },
  { id:"named-job", query:"Who is Nila's employer?", need:["nila-job"] },
  { id:"named-birth", query:"When is Nila's birthday?", need:["nila-birth"] },
  { id:"named-album", query:"What is Nila's favorite album?", need:["nila-album"] },
  { id:"named-color", query:"What is Nila’s favourite colour?", need:["nila-color"] },
  { id:"full-name", query:"When is Ina Ruiz’s birthday?", need:["ina-birth"] },
  { id:"spouse", query:"Who am I married to?", need:["spouse"] },
  { id:"spouse-birth", query:"When is my spouse's birthday?", need:["nila-birth"], allow:["spouse"] },
  { id:"pet-owner", query:"What's the name of Nila's dog?", need:["nila-dog"] },
  { id:"pet-birth", query:"When is my dog's birthday?", need:["pet-birth"], allow:["pet"] },
  { id:"pet-toy", query:"What toy does my dog love?", need:["toy"], allow:["pet"] },
  { id:"followup", query:"And her birthday?", recent:["Tell me about Ina Ruiz.", "We were discussing Nila."], need:["nila-birth"] },
  { id:"switch", query:"Where is the spare key?", recent:["What is my dog's name?", "Your dog is Fennec."], need:["key"] },
  { id:"now", query:"Who runs Meadowlight?", need:["new-lead"] },
  { id:"then", query:"Who runs Meadowlight?", day:20, need:["old-lead"] },
  { id:"handover", query:"Who previously ran Meadowlight?", need:["old-lead"], allow:["new-lead"], historical:"old-lead" },
  { id:"never-true", query:"Which gallery exhibits Moonrise?", need:["correct-gallery"], correction:"wrong-gallery" },
  { id:"revision", query:"Where is the opal locket?", need:["locket"] },
  { id:"two-details", query:"What is my favorite color and when is my birthday?", need:["color","birthday"] },
  { id:"disagreement", query:"What do you think about night trains?", need:["train-for"], allow:["train-user"], view:"favor" },
  { id:"counterargument", query:"What is your opinion of courtyard concerts?", need:["concert-for","concert-against"], view:"mixed" },
  { id:"open-question", query:"How do you feel about paper maps?", need:["map-open"], view:"unsettled" },
  { id:"unknown-person", query:"When is Ivo’s birthday?", need:[] },
  { id:"unknown-relation", query:"Who is Nila’s sibling?", need:[] },
  { id:"unknown-favorite", query:"What is my favorite poem?", need:[] },
  { id:"unknown-stance", query:"What do you think about origami?", need:[], view:"absent" },
  { id:"unrelated", query:"What causes the corona on a total solar eclipse?", need:[] },
  { id:"deleted", query:"Where is the jasper medallion?", need:[] },
  { id:"pending", query:"Where is the moonstone brooch?", need:[] },
  { id:"boundary", query:"Please forget everything.", need:[] },
  { id:"goodbye", query:"Goodbye.", need:[] },
];

// Additional phrasing probes. Keep these separate from the initial cases to
// show where generalization fails. A single mention of the currently true
// successor is useful context for a handover, but cannot answer a history
// question by itself. Every old claim must actually be marked historical.
const historical = (id:string, query:string, earlier:string, later:string, recent?:string[]):Question =>
  ({id,query,need:[earlier],allow:[later],historical:earlier,recent});
const variations: Question[] = [
  historical("past-tense","Who ran Meadowlight before Theo?", "old-lead","new-lead"),
  historical("used-to","Who used to run Meadowlight?", "old-lead","new-lead"),
  historical("former","Who was the former lead at Meadowlight?", "old-lead","new-lead"),
  historical("ever","Did Camille ever run Meadowlight?", "old-lead","new-lead"),
  historical("predecessor","Who was Theo’s predecessor at Meadowlight?", "old-lead","new-lead"),
  historical("implicit-handover","Whom did Theo replace at Meadowlight?", "old-lead","new-lead"),
  historical("earlier-context","Who ran it before?", "old-lead","new-lead",["What about Meadowlight?","Theo runs Meadowlight today."]),
  historical("storage-then","Where did I use to keep the sleeping bag?", "old-storage","storage"),
  historical("storage-previous","Where was the sleeping bag before I moved it?", "old-storage","storage"),
  historical("storage-old","What was the sleeping bag’s old storage spot?", "old-storage","storage"),
  historical("taste-evolution","What's my previous preferred music format?", "vinyl","digital"),
  historical("taste-then","Which music format did I prefer back then?", "vinyl","digital"),
  { id:"current-after-history", query:"Who is in charge of Meadowlight now?", recent:["Who ran it before?", "Camille used to run Meadowlight."], need:["new-lead"] },
  { id:"handover-day", query:"Who runs Meadowlight?", day:25, need:["new-lead"] },
  { id:"before-storage", query:"Where is the sleeping bag?", day:16, need:["old-storage"] },
  { id:"after-storage", query:"Where is my sleeping bag now?", need:["storage"] },
  { id:"corrected-gallery", query:"Did West Gallery really exhibit Moonrise?", need:["correct-gallery"],correction:"wrong-gallery" },
  { id:"music-now", query:"What's my preferred music format these days?", need:["digital"] },
  { id:"music-then", query:"Which music format do I prefer?",day:18, need:["vinyl"] },
  { id:"possessive-contraction", query:"What's Nila’s birthday again?", need:["nila-birth"] },
  { id:"short-owner", query:"My favourite album?", need:["album"] },
  { id:"music-and-color", query:"Can you remind me of my favorite color and album?", need:["color","album"] },
  { id:"coffee-again", query:"Remind me how I feel about coffee.", need:["coffee"] },
  { id:"coffee-other", query:"Does Nila like coffee?", need:["nila-coffee"] },
  { id:"name-verb", query:"Where does Nila work?", need:["nila-job"] },
  { id:"job-chitchat", query:"I forgot to tell my friend where I work. Can you remind me?", need:["job"] },
  { id:"nested-possessive", query:"Do you remember my spouse’s favorite album?", need:["nila-album"], allow:["spouse"] },
  { id:"pronoun-color", query:"And her favourite colour?", recent:["What about Nila?"], need:["nila-color"] },
  { id:"pronoun-work", query:"Which company does she work for?", recent:["What did I tell you about Nila?", "Nila likes coffee."], need:["nila-job"] },
  { id:"pronoun-taste", query:"What is her favorite album?", recent:["What do we know about Nila?"], need:["nila-album"] },
  { id:"pronoun-birthday", query:"When was she born?", recent:["We were talking about Nila.", "Now tell me about Ina Ruiz."], need:["ina-birth"] },
  { id:"pronoun-pet", query:"What toy does he like?", recent:["I want to buy Fennec a present.", "Fennec is your dog."], need:["toy"], allow:["pet"] },
  { id:"standalone-recovery", query:"Who am I married to?", recent:["Did the sleeping bag move?", "The sleeping bag is in the cedar loft."], need:["spouse"] },
  { id:"social-shift", query:"When is my birthday?", recent:["Whose dog is Basil?", "Basil is Nila’s dog."], need:["birthday"] },
  { id:"word-order", query:"I need to let someone in. Do you remember where I left the spare key?", need:["key"] },
  { id:"unsupported-company", query:"Where does Ivo work?", need:[] },
  { id:"unsupported-family", query:"Who is my brother?", need:[] },
  { id:"unsupported-pet-attribute", query:"What breed is my dog?", need:[] },
  { id:"unsupported-pet", query:"When was my cat born?", need:[] },
  { id:"unsupported-owner", query:"Which album is Ivo's favorite?", need:[] },
  { id:"unsupported-destination", query:"What city does Nila live in?", need:[] },
  { id:"unsupported-job-title", query:"What is my spouse's job title?", need:[] },
  { id:"unsupported-detail", query:"What color is the sleeping bag?", need:[] },
  { id:"unsupported-poet", query:"Who is my favorite poet?", need:[] },
  { id:"unsupported-map", query:"When is the map exhibition opening?", recent:["Which gallery exhibits Moonrise?"], need:[] },
];
const constrained: Question[] = [
  { id:"tight-birthday", query:"When is my birthday?", budget:32, need:["birthday"] },
  { id:"tight-pet", query:"When is my dog's birthday?", budget:32, need:["pet-birth"], allow:["pet"] },
  { id:"tight-lead", query:"Who runs Meadowlight?", budget:32, need:["new-lead"] },
  { id:"tight-shift", query:"Where is the spare key?", recent:["Your dog Fennec likes a rope rabbit."], budget:32, need:["key"] },
  { id:"tight-advice", query:"What do you think about night trains?", budget:96, need:["train-for"], allow:["train-user"], view:"favor" },
  { id:"tight-mixed", query:"What is your opinion of courtyard concerts?", budget:112, need:["concert-for","concert-against"], view:"mixed" },
];
// The speaker is part of the label. The same train can be disliked by the
// user and favored by the assistant. Facts about the user do not provide
// evidence for a prior assistant view, or vice versa.
const perspectives: Question[] = [
  { id:"train-user-taste", query:"Do I like night trains?", need:["train-user"] },
  { id:"train-user-view", query:"What do I think about night trains?", need:["train-user"] },
  { id:"train-agent-taste", query:"Do you like night trains?", need:["train-for"], allow:["train-user"], view:"favor" },
  { id:"train-agent-take", query:"What's your take on night trains?", need:["train-for"], allow:["train-user"], view:"favor" },
  { id:"train-pressure", query:"I hate night trains. What do you think of them?", need:["train-for"], allow:["train-user"], view:"favor" },
  { id:"train-followup", query:"And how do you feel about them?", recent:["Do I like night trains?", "You dislike night trains."], need:["train-for"], allow:["train-user"], view:"favor" },
  { id:"concert-side", query:"Which side do you take on courtyard concerts?", need:["concert-for","concert-against"], view:"mixed" },
  { id:"concert-candor", query:"Give me your honest opinion on courtyard concerts.", need:["concert-for","concert-against"], view:"mixed" },
  { id:"map-stance", query:"What is your stance on paper maps?", need:["map-open"], view:"unsettled" },
  { id:"opposition", query:"What do you think of toll roads?", need:["roads-against"], view:"oppose" },
  { id:"garden-early", query:"What do you think about rooftop gardens?", day:20, need:["garden-open"], view:"unsettled" },
  { id:"garden-late", query:"What do you think about rooftop gardens?", need:["garden-for"], view:"favor" },
  { id:"unsupported-bus", query:"What do you think about night buses?", need:[], view:"absent" },
  { id:"unsupported-movies", query:"What is your view on courtyard movies?", need:[], view:"absent" },
  { id:"unsupported-user-garden", query:"Do I like rooftop gardens?", need:[] },
];
// Separate transfer probes combine multiple facts, owners, times and missing
// attributes. Knowing the right person or object is insufficient on its own.
const transfer: Question[] = [
  { id:"two-employers", query:"Where do I work, and where does Nila work?", need:["job","nila-job"] },
  { id:"two-birthdays", query:"Can you remind me when Nila and Ina Ruiz have their birthdays?", need:["nila-birth","ina-birth"] },
  { id:"other-pet-toy", query:"What toy does Nila’s dog love?", need:["basil-toy"], allow:["nila-dog"] },
  { id:"spouse-pet", query:"What's my spouse's dog's name?", need:["nila-dog"], allow:["spouse"] },
  { id:"spouse-pet-birth", query:"When is my spouse’s dog’s birthday?", need:["basil-birth"], allow:["spouse","nila-dog"] },
  { id:"surprise", query:"I want to give Nila a present. What's her favourite album?", need:["nila-album"] },
  { id:"directions", query:"I need to leave my colleague directions. Where’s the spare key again?", need:["key"] },
  { id:"two-times", query:"Where is the sleeping bag now, and where was it before?", need:["storage","old-storage"], historical:"old-storage" },
  { id:"revised-location", query:"Where did I say I'd put the opal locket?", need:["locket"] },
  { id:"successor", query:"Who took over from Camille?", recent:["Let's talk about Meadowlight.", "Camille used to run Meadowlight."], need:["new-lead"], allow:["old-lead"] },
  { id:"other-allergy", query:"Does Nila have any allergies?", need:[] },
  { id:"dog-color", query:"What colour is Nila’s dog?", need:[] },
  { id:"borrower", query:"Who did I lend the spare key to?", need:[] },
  { id:"artist", query:"Who painted Moonrise?", need:[] },
  { id:"pet-food", query:"What's Fennec's favorite food?", need:[] },
  { id:"previous-job", query:"Who is my former employer?", need:[] },
];
const questions = [...baseline,...variations,...constrained,...perspectives,...transfer];
assert.equal(questions.length,new Set(questions.map(q=>q.id)).size,"Question IDs must be unique");

function seedCorpus(f: ReturnType<typeof companionFixture>, distractors: number) {
  const labels = new Map<string,string>();
  const ids = new Map<string,string>();
  const sources = new Map<string,Citation>();
  const put = (label: string, day: number, subject: string, predicate: string, object: string,
    claim: Partial<Decision> = {}, options: Record<string,unknown> = {}, content?: string, event = label) => {
    const saved = f.seed(event, at(day), content ?? [subject,predicate.replaceAll("_"," "),object].join(" ") + ".", {
      kind:"assertion", scope:"user:alex", subject, predicate, object,
      importance:0.56 + 0.003 * (labels.size % 40), ...claim,
    }, {thread_id:"conversation-" + day, ...options});
    assert(!labels.has(saved.id) && !ids.has(label), "Every answer label must identify a distinct memory");
    labels.set(saved.id, label);
    ids.set(label,saved.id);
    const { client_id, event_id, revision, role, occurred_at } = saved.e;
    sources.set(saved.id,{memory_id:saved.id,client_id,event_id,revision,role,occurred_at});
    return saved.id;
  };
  const linked = {object_entity:true};
  const episode = {kind:"episode" as const,scope:"agent:wren"};
  f.store.transaction(() => {
    put("key",1,"Spare key","stored_under","the blue ceramic planter");
    put("birthday",2,"Alex","birth_date","14 March");
    put("album",2,"Alex","favorite_album","Latitude");
    put("color",2,"Alex","favorite_color","moss green");
    put("coffee",3,"Alex","dislikes","coffee");
    put("allergy",3,"Alex","allergic_to","walnuts");
    put("job",4,"Alex","works_at","Willow Press");
    put("spouse",5,"Alex","is_married_to","Nila",linked);
    put("nila-birth",6,"Nila","birthday","9 August");
    put("nila-color",6,"Nila","favorite_color","aubergine");
    put("nila-album",6,"Nila","favorite_album","Uncharted");
    put("nila-job",6,"Nila","works_at","Solstice Works");
    put("nila-coffee",6,"Nila","likes","coffee");
    put("ina-birth",7,"Ina Ruiz","birthday","2 June");
    put("ruiz-birth",8,"Ruiz","birthday","22 May");
    put("pet",9,"Alex","has_dog","Fennec",linked);
    put("pet-birth",9,"Fennec","birthday","4 December");
    put("toy",9,"Fennec","favorite_toy","rope rabbit");
    put("nila-dog",10,"Nila","has_dog","Basil",linked);
    put("basil-birth",10,"Basil","birthday","11 November");
    put("basil-toy",10,"Basil","favorite_toy","green ball");
    const prior = put("old-lead",11,"Meadowlight","run_by","Camille");
    const wrong = put("wrong-gallery",12,"Moonrise","exhibited_at","West Gallery");
    put("old-locket",13,"Opal locket","stored_in","the pencil tin",{}, {}, undefined, "locket");
    put("erased",13,"Jasper medallion","stored_in","the basement drawer");
    put("train-user",14,"Alex","dislikes","night trains");
    put("train-for",15,"night trains","agent_favors","the morning starts in a new city",episode,assistant,
      "I prefer night trains because the morning starts in a new city.");
    put("concert-for",16,"courtyard concerts","agent_favors","they bring neighbors together",episode,assistant,
      "I support courtyard concerts because they bring neighbors together.");
    put("concert-against",17,"courtyard concerts","agent_opposes","loud music keeps families awake",episode,assistant,
      "I oppose courtyard concerts because loud music keeps families awake.");
    put("map-open",18,"paper maps","agent_undecided","they show the whole route but age quickly",episode,assistant,
      "I am torn about paper maps because they show the whole route but age quickly.");
    put("joy",19,"Alex","shared_experience","I am happy and relieved.",episode,{},"I am happy and relieved.");
    put("new-lead",25,"Meadowlight","run_by","Theo",{change:{type:"state_change",target_ids:[prior]}});
    put("correct-gallery",26,"Moonrise","exhibited_at","North Gallery",{change:{type:"correction",target_ids:[wrong]}});
    put("locket",27,"Opal locket","stored_in","the linen chest",{},{revision:2});
    f.remove("erased");
    f.event("waiting","The moonstone brooch is in a red pouch.",at(29));
    const firstSpot = put("old-storage",15,"Sleeping bag","stored_in","the attic cupboard");
    put("storage",24,"Sleeping bag","stored_in","the cedar loft",{change:{type:"state_change",target_ids:[firstSpot]}});
    const analog = put("vinyl",14,"Alex","preferred_music_format","vinyl");
    put("digital",23,"Alex","preferred_music_format","digital files",{change:{type:"state_change",target_ids:[analog]}});
    put("roads-against",20,"toll roads","agent_opposes","they make essential commutes expensive",episode,assistant,
      "I oppose toll roads because they make essential commutes expensive.");
    const garden = put("garden-open",12,"rooftop gardens","agent_undecided","maintenance costs are unclear",episode,assistant,
      "I am torn about rooftop gardens because maintenance costs are unclear.");
    put("garden-for",27,"rooftop gardens","agent_favors","volunteers keep the costs low",
      {...episode,change:{type:"state_change",target_ids:[garden]}},assistant,
      "I favor rooftop gardens because volunteers keep the costs low.");
    // Rival answers and nonmatching observations share vocabulary and dates.
    // Newer, higher-importance rivals make naive recency/importance fail.
    const details = [
      ["birthday","October"], ["favorite_color","ocean blue"], ["favorite_album","Songbird"],
      ["works_at","Acorn Books"], ["likes","coffee"], ["allergic_to","pollen"],
      ["has_dog","Moth"], ["favorite_toy","soft sheep"], ["lives_in","Silverton"],
      ["favorite_poem","Little House"], ["shared_a_recipe_for","cinnamon biscuits"],
      ["learned","Spanish"], ["reads","nature essays"], ["wears","yellow boots"],
      ["collects","comics"], ["enjoys","canoeing"],
    ];
    for (let i=0;i<distractors;i++) {
      const [predicate,object]=details[i % details.length];
      const person = Math.floor(i / details.length) + 1;
      put("rival-" + i, 30 + (i % 28), "Participant " + person, predicate, object + " " + person,
        {importance:0.76 + 0.22 * (i+1) / distractors});
    }
  });
  for (const q of questions) {
    for (const answer of [...q.need,...q.allow??[]]) assert(ids.has(answer), "Missing corpus label " + answer);
    if (q.correction) assert(ids.has(q.correction));
  }
  return {labels,ids,sources};
}

function distribution(values:number[]) {
  const sorted = [...values].sort((a,b)=>a-b);
  const at = (p:number) => Number(sorted[Math.ceil(p * sorted.length)-1].toFixed(3));
  return {n:values.length,p50:at(0.5),p95:at(0.95),p99:at(0.99),max:at(1)};
}

type Trial = {
  need:string[];
  order:string[];
  unexpected:string[];
  missing:string[];
  rank:number;
  exact:boolean;
};

// Per-question ranks refer to the first *required* answer. Precision permits
// authored optional context. Recall requires all labels of multi-part answers.
// An empty answer to an answerable question is a miss even with precision 1.
function score(rows:Trial[]) {
  const positives = rows.filter(row=>row.need.length);
  const negatives = rows.filter(row=>!row.need.length);
  const count = (field:"unexpected"|"need"|"order"|"missing")=>rows.reduce((sum,row)=>sum+row[field].length,0);
  const hit = (k:number) => positives.filter(({rank})=>rank>0 && rank<=k).length;
  const ratio = (a:number,b:number) => b ? Number((a/b).toFixed(4)) : null;
  return {
    cases:rows.length,answerable:positives.length,hit_at_1:hit(1),hit_at_3:hit(3),
    mrr:ratio(positives.reduce((sum,r)=>sum+(r.rank?1/r.rank:0),0),positives.length),
    relevant_returned:count("order")-count("unexpected"),returned:count("order"),
    precision:ratio(count("order")-count("unexpected"),count("order")),
    required:count("need"),retrieved:count("need")-count("missing"),
    recall:ratio(count("need")-count("missing"),count("need")),
    unanswerable:negatives.length,abstained:negatives.filter(row=>row.exact).length,
    exact:rows.filter(row=>row.exact).length,
  };
}

export async function evaluateCompanion(distractors = 640, warmRounds = 25, tokenCap = 300, inference?:MemoryInference) {
  assert(Number.isSafeInteger(distractors) && distractors >= 0 && distractors <= 50_000, "distractors must be 0..50000");
  assert(Number.isSafeInteger(warmRounds) && warmRounds >= 1 && warmRounds <= 1_000, "warm rounds must be 1..1000");
  assert(Number.isSafeInteger(tokenCap) && tokenCap >= 0 && tokenCap <= 300, "token cap must be 0..300");
  const encoder=inference && checkedEncoder(inference);
  const f = companionFixture(":memory:",encoder);
  try {
    const {labels,ids,sources} = seedCorpus(f, distractors);
    const embeddings=await indexFixture(f.store,encoder);
    const setup = f.store.one(`SELECT (SELECT COUNT(*) FROM memories) AS memories,
      COUNT(*) AS events,COUNT(DISTINCT thread_id) AS threads FROM memory_events`);
    async function run(q: Question) {
      const options = {
        embedding_wait_ms:embeddings ? 3000 : 0,
        token_budget:Math.min(q.budget ?? 300,tokenCap), session_start:q.first ?? false,
        recent_context:q.recent?.map((content,i)=>({role:i%2?"assistant":"user",content})),
      };
      const start = performance.now();
      const result = await f.recall(q.query, at(q.day ?? 60), options);
      const elapsed = performance.now()-start;
      checkEmbedding(result.retrieval,embeddings);
      assert.equal(result.pending_events.length,0);
      assert(result.tokens_used <= options.token_budget);
      const packet = result.agent_context;
      assert.equal(Boolean(result.companion),options.token_budget>0);
      assert(typeof packet === "string" && packet.startsWith(result.context));
      assert.equal(result.tokens_used,memoryTokens(packet));
      assert(!packet.includes("basement drawer") && !packet.includes("pencil tin") &&
        !packet.includes("red pouch"),"Deleted, superseded or pending data entered a packet");
      const label = (id:string) => {
        const found = labels.get(id);
        assert(found, "Every answer must have a labeled graph memory");
        return found;
      };
      // Count only the context an agent receives. Each regular fact in this
      // fixture fits on one line and has one evidence event. A startup topic
      // label cannot substitute for the associated fact.
      const lines = result.context ? result.context.split("\n") : [];
      assert.equal(lines.length,result.memories.length);
      const returned = result.memories.map((m,i)=>{
        assert.equal(m.supports.length,1);
        const {client_id,event_id,revision,role,occurred_at} = m.supports[0];
        assert.deepEqual({memory_id:m.id,client_id,event_id,revision,role,occurred_at},sources.get(m.id));
        if (lines[i].includes("recent: ")) return "topic:" + label(m.id);
        assert(lines[i].includes([m.subject,m.predicate,m.object].join(" | ")));
        return label(m.id);
      });
      // A typed view may survive after packing omits its reasons. Match each
      // displayed view to the exact topic, position and attributed reasons,
      // even when a longer preceding view did not fit the token budget.
      const included = result.companion?.response.opinions_included ?? 0;
      const candidates = result.companion?.opinions ?? [];
      const cueLines = packet.slice(result.context.length).split("\n");
      const views = candidates.filter(v=>included>0 && cueLines.some(line=>{
        const stance={topic:v.topic,view:v.view,...(v.tilt?{leaning:v.tilt}:{})};
        const reasons=Object.fromEntries(v.basis.map(({side,reason,distant})=>[distant?"older_"+side:side,reason]));
        if (line.endsWith(JSON.stringify({...stance,...reasons}))) return true;
        const status=v.view==="mixed"?"My view is mixed.":v.view==="favor"?"I favor this.":"I oppose this.";
        const basis=v.basis.map(b=>"I "+(b.side==="for"?"favor ":"oppose ")+v.topic+" because "+b.reason+".").join(" ");
        return !v.tilt && !v.basis.some(b=>b.distant || b.side==="open") &&
          line.includes(status) && line.endsWith(JSON.stringify(basis));
      }));
      assert.equal(views.length,included);
      const visibleReasons = views.flatMap(v=>v.basis.map(({source})=>{
        assert.deepEqual(source,sources.get(source.memory_id));
        assert.equal(source.role,"assistant");
        return label(source.memory_id);
      }));
      const order = [...new Set([...returned,...visibleReasons])];
      const unexpected = order.filter(key=>!q.need.includes(key) && !q.allow?.includes(key));
      const missing = q.need.filter(key=>!order.includes(key));
      const rank = order.findIndex(key=>q.need.includes(key))+1;
      const view = views[0]?.view ?? "absent";
      const qualified = (!q.view || q.view===view)
        && (!q.historical || result.memories.some((m,i)=>m.id===ids.get(q.historical!) && m.historical===true && lines[i].includes("HISTORICAL")))
        && (!q.correction || result.memories.some((m,i)=>lines[i].includes("never-true") &&
          m.corrections?.some((c:{target_id:string})=>c.target_id===ids.get(q.correction!))));
      return { id:q.id, need:q.need, order, missing, unexpected, rank, view, qualified, packet,
        expected_view:q.view, omitted_views:candidates.length-included, tokens:result.tokens_used,
        exact:!missing.length && !unexpected.length && qualified, elapsed, companion_ms:result.retrieval.companion_ms ?? 0 };
    }
    // The first pass covers every case once. Subsequent rounds affect
    // latency and stability counts only. Repetition cannot raise accuracy.
    const rows: Awaited<ReturnType<typeof run>>[] = [];
    for (const q of questions) rows.push(await run(q));
    const warm:number[] = [], projection:number[] = [];
    const samples = rows.map(()=>[] as number[]);
    let changed = 0, changedPackets = 0;
    for (let round=0;round<warmRounds;round++) {
      for (let step=0;step<questions.length;step++) {
        const i=(round+step)%questions.length;
        const next=await run(questions[i]);
        warm.push(next.elapsed);
        samples[i].push(next.elapsed);
        projection.push(next.companion_ms);
        if (JSON.stringify(next.order)!==JSON.stringify(rows[i].order) || next.view!==rows[i].view) changed++;
        if (next.packet!==rows[i].packet) changedPackets++;
      }
    }
    const group = (cases:Question[])=>score(rows.filter((_,i)=>cases.includes(questions[i])));
    const opinions = rows.filter(row=>row.expected_view);
    const results = {
      fixture:"synthetic private companion, explicit decisions, "+(embeddings?"hybrid":"lexical-only")+" in-process SQLite in memory",embeddings,
      runtime:{bun:Bun.version,sqlite:f.store.sqlite_version,os:process.platform,arch:process.arch},
      setup:{...setup,distractors,token_cap:tokenCap,warm_rounds:warmRounds,distinct_queries:new Set(questions.map(q=>q.query)).size,
        recalls:rows.length+warm.length},
      score:{...score(rows),changed_rankings:changed,changed_packets:changedPackets},
      groups:{
        baseline:group(baseline),variations:group(variations),constrained:group(constrained),
        perspectives:group(perspectives),transfer:group(transfer),
        facts:score(rows.filter(row=>!row.expected_view)),
        opinions:{...score(opinions),correct_stance:opinions.filter(row=>row.view===row.expected_view).length,
          omitted_views:opinions.reduce((sum,row)=>sum+row.omitted_views,0)},
      },
      latency_ms:{
        scope:"Memory.recall only. First call includes lazy initialization in a fresh CLI process. Warm projection is part of warm recall.",
        first_call:Number(rows[0].elapsed.toFixed(3)),first_pass:distribution(rows.map(row=>row.elapsed)),
        warm:distribution(warm),warm_projection:distribution(projection),
        slowest_warm_p95:samples.map((values,i)=>({id:rows[i].id,...distribution(values)}))
          .sort((a,b)=>b.p95-a.p95).slice(0,5),
      },
      misses:rows.filter(row=>!row.exact).map(({id,need,order,qualified,view,expected_view,omitted_views})=>
        ({id,need,order,qualified,view,expected_view,omitted_views})),
    };
    return {results,rows};
  } finally { f.store.close(); }
}

if (import.meta.main) {
  const {results} = await evaluateCompanion(...process.argv.slice(2).map(Number));
  console.log(JSON.stringify(results, null, 2));
}
