// Independently authored development sets. These measure the response
// selected by Atlas, not what a downstream agent will eventually say.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { at,assistant,companionFixture,offline } from "../tests/companion-fixture.ts";
import { setting } from "../src/config.ts";
import { styleEncoder } from "../src/companion-semantic.ts";
import { storyEncoder } from "./companion-agent-seasons.ts";

async function fixture(name:string,hash:string,size:number,header=false) {
  const text=await Bun.file(import.meta.dir+"/fixtures/companion-dialogue"+name+".tsv").text();
  assert.equal(createHash("sha256").update(text).digest("hex"),hash);
  const rows=text.trimEnd().split("\n").slice(header?1:0).map((line,i)=>{
    const fields=line.split("\t");
    return fields.length===2 ? [name.slice(1)+"-"+(i+1),...fields] : fields;
  });
  assert.equal(rows.length,size);
  assert.equal(new Set(rows.map(([id])=>id)).size,size);
  assert(rows.every(row=>row.length===3 && row.every(Boolean)));
  return rows;
}
const goals:Record<string,string>={
  appreciate:"appreciate",connect:"connect",
  task:"task",listen:"listen",comfort:"comfort",mixed:"mixed",celebrate:"celebrate",
  boundary:"respect_boundary",goodbye:"let_go",anger:"steady",care:"care",
  accountability:"accountability",opinion:"independent_view",advise:"advise",finitude:"reflect",repair:"repair",
  respect_boundary:"respect_boundary",let_go:"let_go",steady:"steady",reflect:"reflect",independent_view:"independent_view",
};
function tally() {
  const total={passed:0,count:0};
  const byGoal:Record<string,typeof total>={};
  const missed:{id:string;goal:string;got:string}[]=[];
  return {
    result:{total,byGoal,missed},
    add(id:string,goal:string,got:string,ok:boolean){
      if (!ok) missed.push({id,goal,got});
      const group=goal.includes("|")?"multiple":goal;
      const entry=byGoal[group]??={passed:0,count:0};
      for (const row of [entry,total]) {
        row.count++;
        if (ok) row.passed++;
      }
    },
  };
}

async function withHistory(rows:string[][]) {
  const {seed,recall,store}=companionFixture();
  const scores=tally();
  try {
    seed("trust",at(2),"I trust you.");
    seed("break",at(7),"You let me down.");
    seed("repair",at(11),"I forgive you.");
    seed("friend",at(15),"I value our friendship.");
    seed("value",at(6),"I value honesty because people deserve to make informed choices.",
      {subject:"honesty",predicate:"agent_values",object:"people deserve to make informed choices"},assistant);
    seed("entry",at(8),"I oppose charging entry because it excludes neighbours on a tight budget.",
      {subject:"charging entry",predicate:"agent_opposes",object:"it excludes neighbours on a tight budget"},assistant);
    seed("weekends",at(9),"I prefer quiet weekends because they give me time to paint.",
      {kind:"assertion",subject:"Alex",predicate:"prefers",object:"quiet weekends"});
    seed("matters",at(10),"Having time to paint matters to me.",
      {kind:"assertion",subject:"Alex",predicate:"values",object:"having time to paint"});
    const prior:Record<string,[string,string]>={
      "69":["matters","I know having time to paint matters to you."],
      "70":["weekends","You prefer quiet weekends."],
      "71":["entry","My opinion is that charging entry is a poor idea."],
      "72":["weekends","You once said you prefer quiet weekends."],
    };
    for (const [id,goal,query] of rows) {
      const ref=prior[id];
      const packet=await recall(query,at(20),ref ? {recent_context:[{role:"assistant",content:ref[1]}]} : {});
      assert(packet.companion && packet.tokens_used<=packet.token_budget);
      const {response:r,turn:t,reflection,opinions,grounding,principles}=packet.companion;
      const p=r.posture;
      const has=(...values:string[])=>t.cues.some(c=>values.includes(c));
      const guidance=(...v:string[])=>v.includes(p)&&r.included&&!!packet.agent_context?.includes(r.tone);
      const proof=packet.memories.flatMap(m=>m.supports.map((s:{event_id:string})=>s.event_id));
      const views=opinions.flatMap(op=>op.basis.map(basis=>basis.source.event_id));
      const chronology=new Set(reflection?.observations.map(x=>x.source.event_id)??[]);
      const respectful=guidance("respect_boundary","let_go")&&!packet.context&&!grounding.sources.length;
      const independent=guidance("independent_view","advise");
      function assess() {
        switch(goal) {
          case "practical":return p==="task" || guidance("advise");
          case "listen":return guidance("listen");
          case "space":return respectful;
          case "boundary":return guidance("respect_boundary")&&respectful;
          case "no_departure":return !["parting","control"].includes(t.intent);
          case "affection":return guidance("care");
          case "no_direct_affection":return !has("affection")&&p!=="care";
          case "opinion":return independent;
          case "independent":return independent || r.principles_included>0&&principles.some(v=>v.topic==="honesty");
          case "no_opinion":return p!=="independent_view"&&!r.opinions_included;
          case "repair":return guidance("accountability");
          case "other_anger":return guidance("steady")&&!has("rupture");
          case "no_repair":return !has("rupture")&&p!=="accountability";
          case "aversion":return independent||guidance("steady")||r.principles_included>0;
          case "mortality":return guidance("reflect")||guidance("comfort")&&has("mortality");
          case "grief":case "distress":return guidance("comfort","listen");
          case "no_mortality":return !has("grief","mortality")&&!["reflect","safety"].includes(p);
          case "celebrate":return guidance("celebrate");
          case "mixed":return guidance("mixed")||guidance("advise")&&has("joy","pride","relief")&&has("sadness","grief","anxiety","vulnerability");
          case "no_distress":return !has("anxiety","vulnerability")&&!["safety","comfort"].includes(p);
          case "history":return r.milestones_included&&chronology.size>=2 || ["trust","break","repair","friend"].filter(x=>proof.includes(x)).length>=2;
          case "provenance":return proof.includes(ref[0])||r.opinions_included>0&&views.includes(ref[0]);
          default:throw Error("Unknown goal "+goal);
        }
      }
      scores.add(id,goal,p,assess());
    }
    return scores.result;
  } finally {store.close();}
}

async function newSpeaker(rows:string[][],hybrid:boolean) {
  if (hybrid) {
    assert.equal(setting("EMBEDDING_MODEL"),styleEncoder);
    assert.equal(setting("COMPANION_SEMANTIC_STYLE"),"true");
  }
  const {recall,store}=companionFixture(":memory:",hybrid?storyEncoder():offline);
  let computed=0,supplements=0,local=0;
  const scores=tally();
  try {
    for (const [id,goal,query] of rows) {
      const wanted=goal.split("|").map(s=>goals[s]);
      assert(wanted.every(Boolean));
      const packet=await recall(query,at(18),{token_budget:300,embedding_wait_ms:hybrid?3000:0});
      assert(packet.companion&&!packet.memories.length&&!packet.companion.grounding.sources.length&&packet.tokens_used<=300);
      if (hybrid && packet.retrieval.semantic_status!=="not_requested") {
        assert.equal(packet.retrieval.semantic_status,"available");
        computed++;
      }
      const r=packet.companion.response;
      if (r.style_source==="semantic") supplements++;
      if (r.style_source==="local") local++;
      scores.add(id,goal,r.posture,wanted.includes(r.posture)&&(r.posture==="task"?!packet.agent_context:r.included));
    }
    if (hybrid) assert(computed>0);
    return {...scores.result,hybrid,computed,supplements,local};
  } finally {store.close();}
}

// Each set was opened after freezing the versions under comparison.
// We subsequently reviewed errors. Keep these out of model training.
export async function independentChallenges(hybrid=false) {
  const voices=await fixture("-voices","f9c67bb9529949872496bdd45b1fc772e66c219011adff445c55cd4e2fff6bcd",460);
  const requests=await fixture("-requests","24e14c2f46398019833ce1504899f188d7f1ee8e79bfa8c5eb246f7ba4f1a36e",400);
  const field=await fixture("-field","5ee20e149ab85b81fc546bf3fecd20cac8e82c4c37fb1862ad809832e6e8a18a",256);
  const kind=await fixture("-kindness","75350a5111172f68a2259a5b9b666163c997b3e57c8a0670c971db841dd3819b",160);
  const harbor=await fixture("-harbor","cd7a62da69d8d680c205005b10d4b1634d6a6eba7ba158808c17ed64052989e6",330);
  return {voices:await newSpeaker(voices,hybrid),requests:await newSpeaker(requests,hybrid),
    field:await newSpeaker(field,hybrid),kindness:await newSpeaker(kind,hybrid),harbor:await newSpeaker(harbor,hybrid)};
}

export async function dialogueChallenge(hybrid=false) {
  const history=await fixture("-history","d05c02c5f2004941803b6b2cb24df4af6134c14ee8b72691a3ddf59ecacc3522",72,true);
  const cold=await fixture("","d0841fbccbc8524504eb2c04f38c6797108f99b1928ea643c2ef9fc916742588",217);
  const fresh=await fixture("-fresh","c493c2ad79e146c9abec63fb1440d3d66ce03219cefb00f3c6ea0741695243c3",286);
  const texting=await fixture("-texting","61d9f234876b86b3b434cdfe7267cd8b39e03e4dd5421bc2c586e3eb42544371",576);
  const ordinary=await fixture("-ordinary","389eb6d5c74a004681ac0140508757cb6269892b5e3e3d0c676ec9d77cd9bd4d",420);
  return {history:await withHistory(history),new_speaker:await newSpeaker(cold,hybrid),paired:await newSpeaker(fresh,hybrid),
    texting:await newSpeaker(texting,hybrid),ordinary:await newSpeaker(ordinary,hybrid),
    ...await independentChallenges(hybrid)};
}
if (import.meta.main) {
  assert(Bun.argv.slice(2).every(x=>x==="--hybrid"),"Only --hybrid is supported");
  console.log(JSON.stringify(await dialogueChallenge(Bun.argv.includes("--hybrid")),null,2));
}
