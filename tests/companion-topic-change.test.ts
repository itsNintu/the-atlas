import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";

const owner={valid_at:undefined,companion_details:true,unverified_speaker:false,token_budget:300};
const pair=(question:string,reply:string)=>[
  {role:"user",content:question},{role:"assistant",content:reply}];
const moments=[
  ["I put a stone bird in the wooden chest.","And what did I leave in the wooden chest?"],
  ["I lent Omar my pruning shears on Saturday.","Who did I leave those pruning shears with again?"],
  ["I signed the circus poster at a flea market.","Where was I when I signed that circus poster?"],
  ["I learned to sharpen my carving knife with a whetstone.","How did I learn to hone my carving knife?"],
  ["I lost an amber earring at the swimming pool.","What did I lose at the swimming pool?"],
];
const episode={predicate:"personal_moment"};
test("two clues in a new question can outweigh every word of the previous answer",async()=>{
  const f=companionFixture();
  try {
    moments.forEach(([story],i)=>expect(f.seed(String(i),at(i+1),story,episode).id).toBeTruthy());
    for (const [id,[story,ask]] of moments.entries()) {
      for (const [other,previous] of moments) {
        if (other===story) continue;
        const recent_context=pair(previous,other.replace(/^I /,"You ").replaceAll(" my "," your "));
        const packet=await f.recall(ask,at(10),{...owner,recent_context});
        expect(packet.companion?.recollections?.map(r=>r.source.event_id),ask).toEqual([String(id)]);
        expect(packet.agent_context).toContain(story);
        expect(packet.agent_context).not.toContain(other);
        expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
      }
    }
    const q=moments[0][1],prior=pair("How did I sharpen my carving knife?","You used a whetstone.");
    for (const extra of [{withhold_history:true},{token_budget:0},{companion_details:false},
      {recent_context:pair("I'm sharing my screen.","Okay.")}]) {
      const p=await f.recall(q,at(10),{...owner,recent_context:prior,...extra});
      expect(p.agent_context).not.toContain("stone bird");
    }
    f.remove("0");
    const p=await f.recall(q,at(10),{...owner,recent_context:prior});
    expect(p.companion?.recollections).toBeUndefined();
    expect(p.agent_context).not.toMatch(/stone bird|whetstone/);
  } finally {f.store.close();}
});

test("a previously named object can still disambiguate the next request",async()=>{
  const f=companionFixture();
  try {
    f.seed("blue",at(1),"I left my hammer in my blue tool bag.",episode);
    f.seed("green",at(2),"I left a file in my green tool bag.",episode);
    const read=async (query:string,recent_context:ReturnType<typeof pair>)=>
      (await f.recall(query,at(10),{...owner,recent_context})).companion?.recollections?.map(x=>x.source.event_id);
    const full="What did I leave in the tool bag?";
    expect(await read(full,[])).toBeUndefined();
    for (const color of ["blue","green"]) {
      const recent=pair("I found the "+color+" tool bag.","The "+color+" one was special.");
      for (const query of [full,"What did I leave in it?"]) expect(await read(query,recent)).toEqual([color]);
    }
  } finally {f.store.close();}
});

test("a fresh request for words addressed to a named person keeps the setup local",async()=>{
  const f=companionFixture();
  try {
    f.seed("job",at(3),"Nella works at Glass Orchard.",{kind:"assertion",subject:"Nella",
      predicate:"works_at",object:"Glass Orchard"});
    const recent_context=pair("Do you remember Nella?","I remember Nella.");
    const read=(query:string)=>f.recall(query,at(11),{...owner,recent_context});
    for (const q of ["My friend Ada passed her driving test. What's a kind thing to say to Ada?",
        "My friend Ron said “I love you” to his wife today. How can I congratulate Ron?"]) {
      const p=await read(q);
      expect(p.retrieval.context_messages_used).toBe(0);
      expect(p.agent_context).not.toMatch(/Nella|Glass Orchard/);
    }
    const followup=await read("Where does she work?");
    expect(followup.retrieval.context_messages_used).toBe(2);
    expect(followup.agent_context).toContain("Glass Orchard");
  } finally {f.store.close();}
});
