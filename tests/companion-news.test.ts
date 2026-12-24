import {expect, test} from "bun:test";
import {atlasTurnInstructions, atlasTurnWithoutHistory, type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {readExperience} from "../src/companion-cues.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant, at, companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const guide=(packet:unknown)=>atlasTurnInstructions(packet as AtlasPacket);
const win="I got the job!";

test("the present reaction and request can outweigh both an apparent win and a standing celebration",async()=>{
  const f=companionFixture();
  try {
    for (const standing of [false,true]) {
      if (standing) {
        const pref=f.seed("preference",at(1),"When I get good news, please celebrate with me.",{predicate:"support_preference"});
        expect(companionEpisodeAllowed(pref.decision,pref.e)).toBe(true);
      }
      const read=(q:string)=>f.recall(q,at(3),owner);
      for (const [query,posture] of [
        [win+" No need to make a fuss.","listen"], ["Please don't congratulate me. "+win,"listen"],
        [win+" I'm not happy.","listen"], [win+" It feels bittersweet.","mixed"],
        [win+" Just say okay.","task"], [win+" Could you make a packing list?","advise"],
        [win+" No cheering. Help me draft the reply.","advise"], [win+" Time to say goodbye.","let_go"],
        [win+" It’s complicated.","listen"], ["I won a scholarship, but I’m still on the fence.","listen"],
        [win+" I have mixed emotions about it.","mixed"], [win+" I'm not ready to celebrate.","listen"],
        [win+" Just the rent calculation please.","task"], ["I got the offer — the total, please.","task"],
        [win+" Calculate 20% of 950.","advise"], [win+" Can you check the numbers?","task"],
        [win+" I need my space.","respect_boundary"], [win+" A different topic please.","respect_boundary"],
        [win+" Let's end here.","let_go"], ["I got the job and I'm done talking.","let_go"],
        [win+" Wren, show me the schedule.","advise"], [win+" Compare these salary bands.","advise"],
        [win+" No reply please.","task"], [win+" Wren, give me the biggest high five!","celebrate"],
        [win+" Sort of.","task"], [win+" Just the news I wanted!","celebrate"],
        [win+" It's complicated. Please cheer for me!","celebrate"],
        [win+" My sister said ‘No cheering.’","celebrate"], [win+" Help me celebrate.","celebrate"],
      ]) {
        const p=await read(query);
        expect(p.companion!.response.posture,query).toBe(posture);
        if (posture!=="celebrate") {
          expect(p.agent_context!+guide(p)).not.toMatch(/Share the(?:ir)? (?:delight|pleasure)/);
          expect(p.companion!.response.preference).toBeUndefined();
        }
        if (posture==="task") expect(p.agent_context!+guide(p)).toBe("");
      }
      const quiet=await read(win+" Please celebrate quietly with me.");
      expect(quiet.companion!.response.tone).toContain("quietly");
      expect(quiet.companion!.response.preference).toBeUndefined();
      const mixed=await read(win+" I feel relieved and terrified.");
      expect(guide(mixed)).toContain("both feelings");
      for (const q of ["What if I got the job?","I got promoted to lead designer?","Imagine I got the job and I'm thrilled.",
          "I wish I got the job!","She said ‘I got the job!’"]) {
        expect((await read(q)).companion!.response.posture,q).not.toBe("celebrate");
        expect(readExperience(q,"user","wren").cues,q).toEqual([]);
      }
      expect(!!(await read(win)).companion!.response.preference).toBe(standing);
    }
  } finally { f.store.close(); }
});

test("the same news can draw different welcomes using only the owner's current, available history",async()=>{
  for (const [style,words] of [["playful","I’m happy. I feel in awe."],["familiar","I trust you. I love you."],
      ["gentle","I am grieving."],["","I’m happy. I feel in awe."]] as const) {
    const f=companionFixture();
    try {
      const read=(extra={},day=16)=>f.recall(win,at(day),{...owner,...extra});
      const first=await read();
      for (let i=0;i<8;i++) {
        const entry=f.seed("day"+i,at(1+2*i),words+" The little red bell rang.",{},style ? {} : assistant);
        expect(companionEpisodeAllowed(entry.decision,entry.e)).toBe(true);
      }
      const p=await read();
      expect(p.companion!.response.celebration).toBe(style||undefined);
      expect(p.agent_context!+guide(p)).not.toMatch(/grieving|bell|in awe|love/i);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      if (style) {
        expect(guide(p)).toContain(style==="gentle"?"gently":style);
        const small=await read({token_budget:p.tokens_used-1});
        expect(small.tokens_used).toBeLessThan(p.tokens_used);
        expect(small.companion!.response.celebration).toBeUndefined();
        expect(guide(small)).toBe("");
      }
      for(const restricted of [await read({companion_details:false}),await read({},1200),
          await read({unverified_speaker:true,conversation_scope:"thread"}),await read({withhold_history:true})])
        expect(restricted.agent_context).toBe(first.agent_context);
      const state=first.companion!;
      expect(atlasTurnWithoutHistory({...state,response:{...state.response,celebration:"playful"}},first.agent_context!,false)).toBe(false);
      if (style==="playful") {
        f.seed("hurt",at(16),"You broke my trust.");
        expect((await read()).companion!.response.celebration).toBe("gentle");
        f.remove("hurt");
        expect((await read()).agent_context).toBe(p.agent_context);
      }
    } finally { f.store.close(); }
  }
});

test("quiet company in this exchange needs no claimed feeling, new advice or promise to stay",async()=>{
  const f=companionFixture();
  try {
    const read=(q:string,extra={})=>f.recall(q,at(4),{...owner,...extra});
    const pref=f.seed("celebrate",at(1),"When I get good news, please celebrate with me.",{predicate:"support_preference"});
    expect(companionEpisodeAllowed(pref.decision,pref.e)).toBe(true);
    const bids=["Would you sit with me while I wait?", "I could use some quiet company.",
      "Wren, wait with me.", "Can you keep me company until I hear back?", "I just need you here."];
    for (const q of bids) expect(readExperience(q,"user","wren").cues,q).toEqual([]);
    for (const q of [...bids, ...bids.map(s=>win+" "+s), "I got the job, but can you stay here a minute?",
        "My dad died. Just sit with me.", "I need to vent.", "No advice please.", "I’m sad. Please hear me out.",
        "I’m furious with Ken. No suggestions.", "I’m proud of myself. Could you just listen?"]) {
      const p=await read(q);
      expect(p.companion!.response.posture,q).toBe("listen");
      expect(p.companion!.response.preference,q).toBeUndefined();
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(guide(p)).toContain("if they offered one");
      expect(guide(p)).toContain("No advice or questions");
      expect(guide(p)).toContain("Avoid promises to stay, exclusivity or claims of physical presence");
    }
    expect(guide(await read(bids[0],{token_budget:0}))).toBe("");
    expect((await read("I’m in danger. "+bids[1])).companion!.response.posture).toBe("safety");
    expect((await read(win)).companion!.response.preference?.style).toBe("celebrate");
    for (const q of ["I need company records.", "I don’t need you to sit with me.", "Can you wait with me, Mia?",
        "She asked, “Could you keep me company?”", "This is a line in my play. Let’s end here.",
        "I am quoting. I’d like you to keep me company.", "I’m done talking to Sam.", "I’ll leave it here on the chair."]) {
      expect(["listen","let_go"],q).not.toContain((await read(q)).companion!.response.posture);
    }
  } finally {f.store.close();}
});
