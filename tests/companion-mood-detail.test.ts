import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";

const check="How are you feeling right now?";
const owner={companion_details:true,unverified_speaker:false};
test("a fresh feeling can stand out against a steady background, with no implied cause",async()=>{
  for (const [text,signal,question] of [
    ["I wonder what lives under the ice.","curiosity","Are you curious?"],
    ["I marvel at the size of the galaxy.","wonder","Do you feel wonder?"],
    ["I am proud of the result.","admiration","Are you impressed?"],
    ["I'm relieved the bridge reopened.","relief","Are you relieved?"],
    ["I hope our seedlings survive.","hope","Are you hopeful?"],
    ["I was treated unfairly.","anger","Are you angry?"],
  ]) {
    const f=companionFixture();
    try {
      const when=at(11);
      f.seed("early",at(1),"I trust you.");
      const old=await f.recall(check,when,owner);
      const {e,decision}=f.seed("now",when,text);
      expect(companionEpisodeAllowed(decision,e),text).toBe(true);
      for (const q of [check,"What is your mood?",question]) {
        const p=await f.recall(q,when,owner);
        expect(p.agent_context,q).toContain(signal);
        expect(p.agent_context).not.toMatch(/\b(?:ice|galaxy|result|bridge|seedlings|unfairly)\b/);
        if (q!==question) expect(p.companion?.reflection).toMatchObject({focus:"check_in",observations:[]});
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
        expect((await f.recall(q,when,{...owner,token_budget:p.tokens_used-1})).agent_context).toBe("");
      }
      if (signal==="anger") expect((await f.recall(check,when,owner)).agent_context).toContain("Avoid blame");
      expect((await f.recall(check,at(18),owner)).agent_context).toContain("steady");
      for (const q of ["How are you?","Hello","Goodbye","What is twelve times seven?"])
        expect((await f.recall(q,when,owner)).agent_context,q).not.toContain(signal);
      expect((await f.recall(check,when,{...owner,withhold_history:true})).agent_context).not.toContain(signal);
      f.remove("now");
      expect((await f.recall(check,when,owner)).agent_context).toBe(old.agent_context);
    } finally {f.store.close()}
  }
});

test("a broad check-in leaves close calls, ambivalence and unsettled trust intact",async()=>{
  const f=companionFixture();
  try {
    f.seed("wonder",at(6),"I marvel at the dancer.");
    f.seed("pride",at(6),"I am proud of the performance.");
    const checkIn=async()=> (await f.recall(check,at(6),owner)).agent_context;
    expect(await checkIn()).not.toMatch(/stands out/);
    f.remove("pride");
    expect(await checkIn()).toContain("wonder stands out");
    f.seed("hurt",at(5),"You broke my trust.");
    expect(await checkIn()).toMatch(/tension/);
    expect(await checkIn()).not.toMatch(/stands out/);
    f.remove("hurt");
    f.seed("mixed",at(6),"I am happy and sad.");
    expect(await checkIn()).toContain("warmth and concern");
    expect(await checkIn()).not.toMatch(/stands out/);
  } finally {f.store.close()}
});
