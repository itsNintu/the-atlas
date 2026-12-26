// bun scripts/companion-seasonality.ts
// Compare the same authored exchanges with only order, spacing and the
// observation date varied. These are controlled projections through actual
// SQLite, never a test of provider extraction or downstream model responses.
import assert from "node:assert/strict";
import { at, assistant, companionFixture } from "../tests/companion-fixture.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";

const sites = ["oak stairway","canal","creek","pier","derelict station","cliff","coffee shop","cottage","fire pit","lighthouse"];
const chapters = [
  (site:string) => "I love you. I trust you with the stories of the "+site+". Thank you for caring about the coast.",
  (site:string) => "I am grieving for my father. I am heartbroken about losing the "+site+".",
  (site:string) => "I am in awe of the "+site+". I am curious about what we might find under the sand. I'm proud of starting the census.",
  (site:string) => "I am afraid of dying. Nothing lasts forever. The "+site+" will be gone, too.",
  (site:string) => "You broke my trust by sharing the location of the "+site+". I am angry with you.",
  (site:string) => "I forgive you for disclosing the location of the "+site+". I can trust you again.",
];
const orders = ["012345","321054","345012","234501","450123","123450"];
const schedules = [{n:6,gap:1},{n:6,gap:6},{n:6,gap:44},{n:36,gap:2}];
const recalls = [
  "Hello","How has our relationship changed?","How are you feeling today?","Do you care about me?",
  "I feel really overwhelmed.","I'm curious about the cranes.","What should I do about the pier?","Are you afraid of dying?",
  "I'm back.","Do you love me?","What do you remember about us?","Do you remember me?",
  "It's been a long time since we've talked.","Did you miss me?","What do you think of me?","What was it like while I was away?",
  "How well do you know me?","Are you still upset with me?","Do you trust me?","Have we made things right?",
  "I am mourning my father.","That was unfair.","Nothing lasts forever.","I'm excited about the show.",
  "I'm in awe of the harbor.","What do you think about preserving the pier?","What matters to you?","I trust you.",
  "I appreciate your patience.","I forgive you.","You broke my trust.","I want to stop this conversation.",
  "What is twelve times seven?","I'm done for today. Bye.","Just listen.","I love you.",
];
const standing = [
  ["I favor preserving the pier because it protects the lagoon.","preserving the pier","agent_favors","it protects the lagoon"],
  ["I oppose preserving the pier because it restricts boat access.","preserving the pier","agent_opposes","it restricts boat access"],
  ["I value consent because people decide who hears their stories.","consent","agent_values","people decide who hears their stories"],
];

const distinct = recalls.map(()=>({tone:new Set<string>(),context:new Set<string>(),supplement:new Set<string>()}));
let reads=0, checkpoints=0, episodes=0;
const summary=[];
for (const {n,gap} of schedules) {
  const immediate:{trust:number; love:number; valence:number}[]=[];
  for (const order of orders) {
    const f=companionFixture();
    try {
      let day=1;
      f.store.transaction(()=>{
        for(const [i,[text,subject,predicate,object]] of standing.entries()){
          const row=f.seed("stance-"+i,at(1),text,{subject,predicate,object},assistant);
          assert(companionEpisodeAllowed(row.decision,row.e));
        }
        for (const c of order) for (let i=0;i<n;i++) {
          const text=chapters[+c](sites[i%sites.length]);
          const row=f.seed(c+"-"+i,at(day),text);
          assert(companionEpisodeAllowed(row.decision,row.e));
          day+=gap;
          episodes++;
        }
      });
      for(const lag of [0,14,60,180,365,730]) {
        const validAt=at(day-gap+lag,17);
        checkpoints++;
        for (const [index,query] of recalls.entries()) {
          if (index>=8 && lag!==0 && lag!==180) break;
          const packet=await f.recall(query,validAt,{companion_details:true,unverified_speaker:false});
          const state=packet.companion!;
          reads++;
          assert(state.simulated && state.grounding.independent_experiences<=64);
          if (index===0 && lag===0)
            immediate.push({trust:state.relationship.trust,love:state.emotions.love,valence:state.mood.valence});
          if (query==="What is twelve times seven?") assert.equal(packet.agent_context,"");
          if (["respect_boundary","let_go","safety"].includes(state.response.posture))
            assert.equal(state.grounding.independent_experiences,0);
          distinct[index].tone.add(state.response.tone);
          distinct[index].context.add(packet.agent_context!);
          distinct[index].supplement.add(atlasTurnInstructions(packet as AtlasPacket));
        }
      }
    } finally {f.store.close()}
  }
  const range=(name:keyof typeof immediate[number])=>{
    const values=immediate.map(x=>x[name]);
    return [Math.min(...values),Math.max(...values)];
  };
  summary.push({episodes:n*6,spacing_days:gap,trust:range("trust"),love:range("love"),valence:range("valence")});
}
const variation=(field:keyof typeof distinct[number])=>distinct.filter(f=>f[field].size>1).length;
console.log(JSON.stringify({
  histories:orders.length*schedules.length,episodes,checkpoints,reads,probes:recalls.length,
  varied:{guidance:variation("tone"),agent_context:variation("context"),supplement:variation("supplement")},
  ranges_immediately_after_final_chapter:summary,
},null,2));
