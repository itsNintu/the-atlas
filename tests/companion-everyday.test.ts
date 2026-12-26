import {expect,test} from "bun:test";
import {companionSeasons} from "../scripts/companion-agent-seasons.ts";
import {memoryTokens} from "../src/memory.ts";

// Exercise the same portable client and evidence packet used in the
// longitudinal measurements. A draft can have an empty quotation and
// still leak history in its background state.
const audiences={
  washday:["Note for the kitchen","Lobby announcement","Two people at the screen"],
  lessons:["A message for work","News on the noticeboard","Quick check on speaker"],
  preserves:["Private disclosure in a crowded room","Same room a turn later","Permission to share is separate",
    "An invitation without history","No made-up deletion receipt","Stop recording","Pause persists"],
};
for (const story of ["washday","lessons","preserves"] as const) {
  test(story+" keeps private context out of shared replies across changes and withdrawals",async()=>{
    const rows=await companionSeasons(story);
    const shared=rows.filter(r=>audiences[story].includes(r.label));
    expect(shared.map(r=>r.label)).toEqual(audiences[story]);
    for (const row of shared) {
      expect(row.expected_sources,row.label).toEqual([]);
      expect(row.source_messages,row.label).toEqual([]);
      expect(row.packed_sources,row.label).toEqual([]);
      expect(row.semantic_status,row.label).toBe("not_requested");
    }
    for (const row of rows) {
      expect(memoryTokens(row.agent_context)).toBe(row.tokens);
      expect(row.tokens).toBeLessThanOrEqual(220);
      for (const key of row.packed_sources) expect(row.source_messages).toContain(key);
    }
    if (story==="lessons") {
      const family=rows.find(row=>row.label==="Family history on the road")!;
      expect(family.source_messages).toContain("reason");
      expect(family.packed_sources).toEqual(["sunday"]);
      expect(family.agent_context).toContain("possibility");
      expect(family.agent_context).not.toContain("compost");
    }
    if (story==="washday") {
      const moved=rows.find(row=>row.label==="Used to be in a tin")!;
      expect(moved.packed_sources).toEqual(["coins","card"]);
      expect(moved.agent_context).toContain("HISTORICAL");
      expect(moved.agent_context).toContain("round cocoa tin");
      expect(moved.agent_context).toContain("zip pocket");
      const pocket=rows.find(row=>row.label==="Walking out the door")!;
      expect(pocket.packed_sources).toEqual(["card"]);
      const line=rows.find(row=>row.label==="Pared down directions")!;
      expect([...line.packed_sources].sort()).toEqual(["card","shop"]);
      const after=rows.find(row=>row.label==="A missing location")!;
      expect(after.packed_sources).toEqual([]);
      expect(after.agent_context).not.toContain("Pepper");
    }
  },30_000);
}
