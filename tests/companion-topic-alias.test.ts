import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryGraph} from "../src/memory-graph.ts";

// Synthetic, explicitly authored ordinary aliases and private episodes.
const details={companion_details:true,unverified_speaker:false};
const ferry="I took the first ferry to the island and folded my ticket into an origami crane.";
const request="Please be honest whenever I share my illustrations with you.";
const opinion="I prefer WPF because quiet carriages help me focus.";
const question="What do you think of WPF?";
const located=(subject:string)=>({kind:"assertion" as const,subject,predicate:"located_in",object:"the studio"});
const view={predicate:"agent_favors",subject:"WPF",object:"quiet carriages help me focus"};

for (const [predicate,content,query] of [
  ["personal_moment",ferry,"What did I tell you about the first ferry to the island?"],
  ["support_preference",request,"What do you think of my illustrations?"],
  ["shared_experience","I am grieving the loss of my mother.","How are you feeling today?"],
  ["agent_favors",opinion,question],
]) test("an ordinary alias cannot replace a literal "+predicate+" subject",async()=>{
  const f=companionFixture();
  try {
    const own=predicate==="agent_favors";
    const canonical=own?"West Pier Ferry":"Acme Mini";
    const subject=own?"WPF":"Speaker";
    f.seed("alias",at(1),own?"West Pier Ferry (WPF) has its office in the studio.":
      "I installed an Acme Mini in the studio. I call it Speaker.",
      {...located(canonical),entity_aliases:[{canonical,aliases:[subject]}]});
    const {decision,id,e}=f.seed("private",at(2),content,own?view:{predicate,subject},own?assistant:{});
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    const check=async()=>{
      expect(f.store.one("SELECT subject FROM memories WHERE id=?",id).subject).toBe(subject);
      expect(f.store.all("SELECT alias FROM memory_alias_sources WHERE event_pk=?",e.id)).toEqual([]);
      const c=await f.state(query,at(4),details);
      expect(c.opinions.length+c.grounding.independent_experiences+(c.recollections?.length??0)
        +Number(c.response.preference?.style==="candid")).toBe(1);
    };
    await check();
    f.remove("alias");
    await check();
    expect(JSON.stringify(memoryGraph(f.memory,f.actor,{agent_id:"wren",valid_at:at(4)}))).not.toContain(canonical);
  } finally { f.store.close(); }
});

test("a later ordinary identity binding changes its own entity, never the speaker's topic",async()=>{
  const f=companionFixture();
  try {
    const prior=f.seed("company",at(1),"WPF has its office in the studio.",located("WPF"));
    const stance=f.seed("stance",at(2),opinion,view,assistant);
    const full=f.seed("expanded",at(3),"WPF stands for West Pier Ferry. Their office is in the studio.",located("West Pier Ferry"));
    f.worker.applyReconciliation({id:full.receipt.job_id},full.e,full.id,{
      index:0,duplicate_ids:[],candidate_identities:[{id:prior.id,subject:"West Pier Ferry"}],
    },[prior]);
    const graph=memoryGraph(f.memory,f.actor,{agent_id:"wren",valid_at:at(4)});
    const source=(id:string)=>graph.nodes.find(n=>n.id===graph.edges.find(edge=>edge.id===id)?.source)?.label;
    expect(source(prior.id)).toBe("West Pier Ferry");
    expect(source(stance.id)).toBe("WPF");
    expect((await f.state(question,at(4),details)).opinions.map(o=>o.topic)).toEqual(["WPF"]);
  } finally { f.store.close(); }
});
