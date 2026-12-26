import {expect,test} from "bun:test";
import {atlasTurnInstructions, type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false};
const budgets=[160,220,300,500];
const subject="evening glass workshops";
const object="the last shuttle leaves before the group can pack their tools and anyone without a car has to wait until another person can take them to the train station";
const account="I came by the evening glass workshops with my neighbors. I watched the last shuttle pull away just as our group packed their tools into the crates by the door. I offered to drive two of them to the train station. I ended up making three journeys along the river before we could all get home that night.";
const query="Do you agree with me about evening glass workshops?";

for (const earlier of [true,false]) test("a compact opinion can retain the user's "+(earlier?"earlier":"later")+" account in full",async()=>{
  const f=companionFixture();
  try {
    const opinion=f.seed("objection",at(8),"I oppose "+subject+" because "+object+".",
      {subject,predicate:"agent_opposes",object},assistant);
    const story=f.seed("shuttle",at(earlier?7:9),account,{predicate:"personal_moment"});
    for(const {decision,e} of [opinion,story]) expect(companionEpisodeAllowed(decision,e)).toBe(true);
    const ask=(token_budget:number)=>f.recall(query,at(16),{...owner,token_budget});
    for(const size of budgets) {
      const p=await ask(size);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.tokens_used).toBeLessThanOrEqual(size);
      expect(p.agent_context).toContain(object);
      expect(p.agent_context).toContain(JSON.stringify(account));
      expect(p.agent_context).toContain(size===160
        ? earlier?"Earlier user report. Influence unknown":"Later user report. Change unsupported"
        : earlier?"came earlier":"came later");
      expect(p.companion?.recollections).toMatchObject([{source:{event_id:"shuttle",role:"user"}}]);
      expect(p.companion?.response.opinions_included).toBe(1);
      expect(atlasTurnInstructions(p as AtlasPacket)).not.toContain("shuttle");
    }
    const short=await ask((await ask(160)).tokens_used-1);
    expect(short.agent_context).toContain(object);
    expect(short.agent_context).not.toMatch(/user report|neighbors|three journeys/i);
    expect(short.companion?.recollections).toBeUndefined();
    f.remove("shuttle");
    expect((await ask(500)).agent_context).not.toContain("neighbors");
  } finally {f.store.close();}
});

test("linked reports name the order of telling while the stronger match retains first claim on space",async()=>{
  const f=companionFixture();
  try {
    const record=(item:string,day:number)=>{
      const line="I used Pippa's "+item+" to show the visiting artist how to carve the two glass sparrows for the exhibition.";
      const {decision,e}=f.seed(item,at(day),line,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    };
    record("templates",11);
    record("sketches",1);
    const q="Pippa wants to know if she should still send templates the old way. Can you remind me what I switched from and why the new way suited the exhibition?";
    const get=(token_budget:number)=>f.recall(q,at(18),{...owner,token_budget});
    for (const size of budgets) {
      const p=await get(size);
      expect(p.agent_context).toMatch(/Earlier user report .*sketches.*\nLater user report .*templates/);
      expect(p.agent_context).not.toMatch(/earlier event|later event|2026-/i);
      expect(p.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["sketches","templates"]);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.tokens_used).toBeLessThanOrEqual(size);
    }
    const single=await get((await get(160)).tokens_used-1);
    expect(single.agent_context).toContain("templates");
    expect(single.agent_context).not.toMatch(/sketches|later user report/i);
    expect(single.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["templates"]);
    f.remove("sketches");
    expect((await get(500)).agent_context).toBe(single.agent_context);
  } finally {f.store.close();}
});

test("simultaneously reported stories get no inferred sequence",async()=>{
  const f=companionFixture();
  try {
    for (const color of ["white","red"])
      f.seed(color,at(4),"I danced in the glass yard. I brought a "+color+" shawl to drape across the railing.",{predicate:"personal_moment"});
    const q="Can you remind me how the two dances in the glass yard went?";
    const p=await f.recall(q,at(18),{...owner,token_budget:160});
    expect(p.companion?.recollections).toHaveLength(2);
    expect(p.agent_context).toContain("same time");
    expect(p.agent_context).not.toMatch(/earlier|later/i);
  } finally {f.store.close();}
});
