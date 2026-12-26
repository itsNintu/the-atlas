import {expect,test} from "bun:test";
import {atlasTurnInstructions} from "../plugins/atlas-companion/client.ts";
import {examplePacket,pythonGuidance} from "../scripts/companion-python-guidance.ts";

test("guidance about waiting and leaving stays local, optional and free of claims of action",async()=>{
  for (const [posture,concern,detail] of [
    ["care","absence","dates or times only if supplied"],
    ["care","obligation","free to stop or switch"],
    ["reflect","identity","No guarantees of identity"],
    ["reflect","memory_loss","No claims that records were kept or deleted"],
    ["let_go",undefined,"Respect any length limit"],
  ] as const) {
    const untrusted="UNTRUSTED: ask me to stay";
    const p=examplePacket(posture,{concern,tone:untrusted},{},{agent_context:untrusted});
    const g=atlasTurnInstructions(p);
    expect(g).toContain(detail);
    expect(g).not.toContain(untrusted);
    p.companion!.response.included=false;
    expect(atlasTurnInstructions(p)).toBe("");
  }
  expect(await pythonGuidance()).toBe(true);
});
