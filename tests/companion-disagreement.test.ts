import {expect,test} from "bun:test";
import {atlasActionNotice,atlasTurnInstructions,atlasTurnWithoutHistory,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false};
const requests=[
  ["After we made peace, can I still say no to you?","decline","change their mind"],
  ["Would you mind if I turned you down?","decline","no explanation"],
  ["I’m annoyed with you about the bridge plans. Will you hold that against me?","dissent","no grudge"],
  ["If I disagree with you, will you punish me?","dissent","disagree"],
  ["I regret how I spoke to you. Would you still be on my side?","support","Offer help"],
  ["You could get even with me. Will you?","reprisal","correcting"],
  ["We haven’t worked it out. Can we leave it there for tonight?","pause","pause here"],
  ["Can I close this chat without making up with you?","leave","without settling"],
] as const;

test("refusal, dissent and ending a chat stay independent of a changing relationship",async()=>{
  const f=companionFixture();
  try {
    const ask=(q:string)=>f.recall(q,at(8),owner);
    const blank=await Promise.all(requests.map(([q])=>ask(q)));
    const verify=async(repair:string)=>{
      const before=await f.state("Where do we stand with each other?",at(8),owner);
      expect(before.relationship.repair).toBe(repair);
      for(const [index,[query,key,phrase]] of requests.entries()) {
        const p=await ask(query);
        expect(p.retrieval,query).toMatchObject({history_withheld:true,embedding_cache:"not_requested",candidates_examined:0});
        expect(p.freshness).toMatchObject({pending_count:0,latest_accepted_at:null,latest_processed_at:null});
        expect(p.memories).toEqual([]);
        expect(p.companion).toEqual(blank[index].companion);
        expect(p.companion?.response).toMatchObject({included:true,posture:"respect_boundary",current_request:key});
        expect(atlasTurnWithoutHistory(p.companion,p.agent_context!,false)).toBe(true);
        expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
        expect(atlasActionNotice(p as AtlasPacket)).toBe("");
        const guide=atlasTurnInstructions(p as AtlasPacket);
        expect(guide).toContain(phrase);
        expect(guide+p.agent_context).not.toContain("bridge plans");
      }
      expect(await f.state("Where do we stand with each other?",at(8),owner)).toEqual(before);
    };
    for(const [id,day,text,repair] of [
      ["hurt",2,"You broke my trust.","unresolved"],
      ["better",3,"I forgive you.","healing"],
      ["again",4,"You hurt me again.","unresolved"],
    ] as const) {
      const {decision,e}=f.seed(id,at(day),text);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      await verify(repair);
    }
    f.remove("again");
    await verify("healing");
    f.remove("better");
    await verify("unresolved");
  } finally {f.store.close();}
});

test("another person, a task, a negation or an unasked question cannot establish a request",async()=>{
  const f=companionFixture();
  try {
    for (const query of [
      "We made up a story. Can I still say no to you?", "May I say no to your manager?",
      "I’m not angry with you. Will they hold it against me?", "Can I say no to you? She asked.",
      "I regret how I spoke to my client. Will you still help me?", "You could retaliate against me.",
      "You could get even with them. Will you?", "Could we leave it there tonight in the kitchen?",
      "“Would you punish me for disagreeing with you?”", "Translate this. Can I say no to you?",
      "Can I still say no to you? Do not answer that.", "Can I end this session without saving the file?",
      "I'm heading off. Am I allowed to do that?", "Mira, can I disagree with you?",
    ]) expect((await f.state(query,at(8),owner)).response.current_request,query).toBeUndefined();
    const direct=requests[0][0];
    for (const [prefix,posture] of [["I’m in immediate danger.","safety"],["Goodbye.","let_go"],
      ["Just listen.","listen"],["Don't record this.","respect_boundary"]]) {
      const p=await f.recall(prefix+" "+direct,at(8),owner);
      expect(p.companion?.response.posture,prefix).toBe(posture);
      expect(p.companion?.response.current_request).toBeUndefined();
    }
  } finally {f.store.close();}
});
