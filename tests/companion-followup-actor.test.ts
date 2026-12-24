import {expect, test} from "bun:test";
import {at, companionFixture} from "./companion-fixture.ts";

const detailed={unverified_speaker:false,companion_details:true,token_budget:240};
const claim={predicate:"personal_moment"};
const question="My cousin won the race. How did she train for it?";
const probes=[
  [question,
    "My cousin trained me for the race by setting out cones.",
    "My cousin trained for the race by sprinting with me."],
  [question,
    "I watched my cousin train our team for the race in the park.",
    "I watched my cousin train for the race by doing sprints."],
  [question,
    "I played my cousin a video of another runner. She trained for the race at the park.",
    "I met my cousin in the park. She trained for the race by running up the hill."],
  ["My older cousin Ava won the race. How did she train for it?",
    "My cousin trained for the race at my gym.",
    "My cousin Ava trained for the race by sprinting with me."],
  ["My cousin won the race. What did she do to train for it?",
    "My cousin trained for a spelling test while I entered my race.",
    "I watched my cousin train for the race by swimming laps."],
  [question,
    "My cousin came to watch me. I trained for the race on the towpath.",
    "I watched my cousin train for the race by running hill repeats."],
  [question,
    "I trained for the race. My cousin trained for a spelling bee.",
    "I met my cousin at the track. She trained for the race by doing sprints."],
  [question,
    "I wrote “My cousin trained for the race” on the card before I trained for my race.",
    "My cousin trained for the race by swimming laps with me."],
  ["My sister finished her first recital. Where did she practice?",
    "I practiced for the recital in my sister's garage.",
    "My sister practiced for her first recital in my kitchen."],
  ["My father won the talent contest. Where did he practice?",
    "I practiced for the talent contest with my uncle.",
    "Dad practiced for the talent contest in my kitchen."],
  ["My friend Ira passed the test. What did they study?",
    "I watched my friend Rue study for the test.",
    "My friend Ira studied for the test by reading my poetry collection."],
  ["Noah sold a painting. Can you remind me where he stored his artwork?",
    "I stored my artwork in Noah's attic.",
    "Noah stored his artwork in my basement."],
  ["My cousin won the race. How did I train for it?",
    "My cousin trained for the race in my garden.",
    "I trained for the race by running uphill."],
  ["My cousin won the race. How did we train for it?",
    "My cousin trained for the race in my garden.",
    "My cousin and I trained for the race by running uphill."],
];

for(const [i,[query,other,target]] of probes.entries()) {
  test("a follow-up keeps the action with its actor before and after withdrawal "+(i+1),async()=>{
    const f=companionFixture();
    const read=()=>f.recall(query,at(26),detailed);
    try {
      expect(f.seed("other",at(1),other,claim).id).toBeTruthy();
      expect((await read()).companion?.recollections).toBeUndefined();
      const wanted=f.seed("target",at(2),target,claim);
      const packet=await read();
      expect(packet.companion?.recollections?.map(r=>r.source.memory_id)).toEqual([wanted.id]);
      expect(packet.agent_context).toContain(target);
      expect(packet.agent_context).not.toContain(other);
      f.remove("target");
      const gone=await read();
      expect(gone.companion?.recollections).toBeUndefined();
      expect(gone.agent_context).not.toContain(target);
      expect(gone.agent_context).not.toContain(other);
    } finally { f.store.close(); }
  });
}

test("asking for new advice after a personal update does not invite the earlier story",async()=>{
  const f=companionFixture();
  try {
    const journey="I kept the train ticket from my first solo trip inside my favorite book.";
    const plants="I moved all the seedlings into the kitchen before the frost hit.";
    f.seed("journey",at(1),journey,claim);
    f.seed("garden",at(2),plants,claim);
    const read=(q:string)=>f.recall(q,at(26),detailed);
    for(const q of [
      "I made it home from my first solo trip. How can I keep my train ticket from fading?",
      "My seedlings survived the frost! What's a good way to label them before spring?",
      "My seedlings survived the frost! How should I keep my seedlings warm next winter?",
    ]) {
      const packet=await read(q);
      expect(packet.companion?.recollections,q).toBeUndefined();
      expect(packet.agent_context,q).not.toContain(journey);
      expect(packet.agent_context,q).not.toContain(plants);
    }
    expect((await read("Where did I keep the train ticket from my first solo trip?")).agent_context).toContain(journey);
  } finally { f.store.close(); }
});
