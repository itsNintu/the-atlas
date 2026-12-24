// Synthetic current messages. No history is populated and no extraction runs.
// Distinguish the specific subject from the broad "reflect" response.
import assert from "node:assert/strict";
import { at, companionFixture, offline } from "../tests/companion-fixture.ts";
import { setting } from "../src/config.ts";
import { styleEncoder } from "../src/companion-semantic.ts";
import { storyEncoder } from "./companion-agent-seasons.ts";
import { corpora, examples } from "./companion-style-model/train.ts";

const sets={
  outro:["b4961a4acaafc0a892852af54d56ab8a3c2bbe8d6dad4b69a3884a78e3ea706f",160],
  crossing:["58c1be8cdf8e4efcab9738d0d815eec3a5f169ef5e180859a6e687d89ef09940",300],
  "season-shift":["3b4cb261fa2740ab4036cd2de905f3a26a7bf8749f4c1a8880fd99e2b81ce890",420],
  shift:["72b8083f161d6b349898237aa3dded3356de34516ccf814014bd950b755fab56",360],
} as const;
const norm=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
type Counter={count:number; passed:number};
const counter=():Counter=>({count:0,passed:0});

async function measure(name:keyof typeof sets,training:Set<string>,hybrid:boolean) {
  const [hash,count]=sets[name];
  const text=(await Bun.file(import.meta.dir+"/fixtures/companion-"+name+".tsv").text()).replaceAll("\r\n","\n");
  assert.equal(new Bun.CryptoHasher("sha256").update(text).digest("hex"),hash);
  const rows=text.trimEnd().split("\n").map(line=>line.split("\t"));
  assert.equal(rows.length,count);
  assert(rows.every(([goal,q,...rest])=>!!q && !rest.length &&
    ["mortality","companion","change","final","goodbye","task"].includes(goal)));
  const encoder=hybrid?storyEncoder():offline;
  const {recall,store}=companionFixture(":memory:",encoder);
  const total=counter(), subjects=counter(), disjoint=counter(), disjointSubjects=counter();
  const byGoal:Record<string,Counter>={};
  const missed:{id:number;goal:string;selected:string}[]=[];
  let computed=0;
  try {
    for (const [index,[goal,query]] of rows.entries()) {
      const packet=await recall(query,at(15),{token_budget:300,companion_details:true,unverified_speaker:false,
        embedding_wait_ms:hybrid?3000:0});
      const state=packet.companion;
      assert(state && !packet.memories.length && !state.grounding.sources.length && packet.tokens_used<=300);
      if (hybrid && packet.retrieval.semantic_status!=="not_requested") {
        assert.equal(packet.retrieval.semantic_status,"available");
        computed++;
      }
      const {posture,included}=state.response;
      const subject=state.turn.reflection_subject;
      const selected=posture==="reflect" ? (subject==="farewell"?"final":subject??posture)
        : posture==="let_go"?"goodbye":posture;
      const passed=goal===selected && (posture==="task" ? !packet.agent_context : included);
      const asked=goal!=="task" && goal!=="goodbye";
      const fresh=!training.has(norm(query));
      const counters=[total,byGoal[goal]??=counter()];
      if (asked) counters.push(subjects);
      if (fresh) counters.push(disjoint);
      if (fresh && asked) counters.push(disjointSubjects);
      for (const c of counters) { c.count++; if (passed) c.passed++; }
      if (!passed) missed.push({id:index+1,goal,selected});
    }
    assert.equal(store.one("SELECT count(*) n FROM memory_events").n,0);
    if (hybrid) assert(computed>0);
    return {total,subjects,disjoint,disjointSubjects,byGoal,computed,missed};
  } finally {store.close();await encoder.close?.();}
}

export async function reflectionEvaluation(hybrid=false) {
  if (hybrid) {
    assert.equal(setting("EMBEDDING_MODEL"),styleEncoder);
    assert.equal(setting("COMPANION_SEMANTIC_STYLE"),"true");
  }
  const training=new Set((await Promise.all(corpora.map(examples))).flat().map(r=>norm(r.query)));
  return {hybrid,outro:await measure("outro",training,hybrid),
    crossing:await measure("crossing",training,hybrid),shift:await measure("shift",training,hybrid),
    seasons:await measure("season-shift",training,hybrid)};
}

if (import.meta.main) {
  const args=Bun.argv.slice(2);
  assert(!args.length || args.length===1 && args[0]==="--hybrid","Usage: bun run bench:dialogue:reflection [--hybrid]");
  console.log(JSON.stringify(await reflectionEvaluation(args.includes("--hybrid")),null,2));
}
