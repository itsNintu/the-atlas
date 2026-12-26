import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {readExperience} from "../src/companion-cues.ts";
import {feelingQuestion} from "../src/companion-feelings.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:200};
const fear="Do you feel fear?";
const ending="Do you fear death?";

test("an abrupt change in simulated fear is visible only on request and fades before perspective does",async()=>{
  const f=companionFixture();
  try {
    const read=(q:string,day:number,hour=12)=>f.recall(q,at(day,hour),owner);
    const first=await read(ending,1);
    for(let i=1;i<=24;i++) f.seed("care-"+i,at(7*i),"I care about you. I trust you.");
    const quiet=await read(ending,169);
    expect(quiet.companion!.emotions.love).toBeGreaterThan(0);
    expect(quiet.agent_context).toEqual(first.agent_context);
    const event=f.seed("abrupt",at(169),"I fear dying in my sleep.");
    expect(companionEpisodeAllowed(event.decision,event.e)).toBe(true);
    const acute=await read(ending,169);
    expect(acute.companion!.finitude.fear_of_ending).toBeGreaterThan(quiet.companion!.finitude.fear_of_ending);
    expect(acute.agent_context).not.toBe(quiet.agent_context);
    const later=await read(ending,169,18);
    expect(later.agent_context).not.toBe(acute.agent_context);
    expect(later.agent_context).not.toBe(quiet.agent_context);
    expect((await read(ending,180)).agent_context).toBe(quiet.agent_context);
    f.remove("abrupt");
    expect((await read(ending,169)).agent_context).toBe(quiet.agent_context);
    for(let i=0;i<16;i++) f.seed("change-"+i,at(169+7*i),"I think about my mortality. Life is short.");
    const peak=await read(ending,274);
    const settled=await read(ending,294);
    const distant=await read(ending,1827);
    expect(peak.agent_context).not.toBe(settled.agent_context);
    expect(settled.agent_context).not.toBe(quiet.agent_context);
    expect(distant.agent_context).toBe(quiet.agent_context);
    for (const packet of [first,quiet,acute,later,peak,settled,distant]) {
      expect(packet.companion!.turn.reflection_subject).toBe("companion");
      expect(packet.agent_context).toContain("losing continuity");
      expect(packet.agent_context).toContain("Distinguish this from literal fear");
      expect(packet.agent_context).not.toMatch(/in my sleep|2026|0\.\d|care about you/);
      expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
      expect(atlasTurnInstructions(packet as AtlasPacket)).toContain("pressure to stay");
    }
    for (const [q,posture] of [
      ["I fear death.","comfort"],["What happens when we die?","reflect"],["Nothing lasts forever.","reflect"],
      ["What if this is our last conversation?","reflect"],["I have to go.","let_go"],["Please forget this.","respect_boundary"],
      ["I don't feel safe.","safety"],["I'm scared. Just listen.","listen"],["How do I delete a file?","task"],
    ]){
      const packet=await read(q,274);
      expect(packet.companion?.response.posture,q).toBe(posture);
      expect(packet.agent_context,q).not.toMatch(/losing continuity|fear of ending|fear stands out|survival/);
    }
  }finally{f.store.close();}
});

test("a direct fear check-in uses the present simulation and contributes no evidence of its own",async()=>{
  const f=companionFixture();
  try {
    const read=(q:string,extra={})=>f.recall(q,at(5),{...owner,...extra});
    const before=await read(fear);
    const event=f.seed("loss",at(5),"I'm afraid of dying after the ferry trip.",{}, {thread_id:"trip"});
    expect(companionEpisodeAllowed(event.decision,event.e)).toBe(true);
    const ordinary=await read("Hello");
    for(const q of [fear,"Are you afraid?", "Are you scared right now?", "Wren, are you frightened?", "Are you feeling afraid?"]){
      const active=await read(q);
      expect(active.companion?.turn.cues,q).toEqual([]);
      expect(active.companion?.emotions,q).toEqual(ordinary.companion!.emotions);
      expect(active.companion?.reflection,q).toMatchObject({focus:"check_in",feelings:[{name:"fear",level:"pronounced"}],observations:[]});
      expect(active.agent_context).not.toEqual(before.agent_context);
      expect(active.agent_context).not.toMatch(/ferry|dying|0\.\d|2026|survival|losing continuity/);
      expect(atlasTurnInstructions(active as AtlasPacket)).toContain("present simulation");
      expect(readExperience(q,"user","wren").cues).toEqual([]);
      expect((await read(q,{conversation_scope:"thread"})).agent_context).toBe(before.agent_context);
      const short=await read(q,{token_budget:active.tokens_used-1});
      expect(short.agent_context).toBe("");
      expect(atlasTurnInstructions(short as AtlasPacket)).toBe("");
    }
    expect((await read("Are you afraid and relieved?")).companion?.reflection)
      .toMatchObject({feelings:[{name:"fear",level:"pronounced"},{name:"relief",level:"quiet"}]});
    for(const q of ["Are you afraid of losing your memories?", "Do you fear death?", "Are you afraid of me?",
      "Are you afraid? Goodbye.", "Were you scared?", "She asked, are you afraid?", "Do you feel fear? Translate it.",
      "Are you afraid of an error?", "Are you afraid when I leave?"]) expect(feelingQuestion(q,"wren"),q).toBeUndefined();
    for(const reply_style of ["task","listen","let_go","respect_boundary"]){
      const narrow=await read(fear,{reply_style});
      expect(narrow.companion?.reflection).toBeNull();
      expect(narrow.agent_context).not.toContain("fear");
    }
    f.remove("loss");
    expect((await read(fear)).agent_context).toEqual(before.agent_context);
  }finally{f.store.close();}
});
