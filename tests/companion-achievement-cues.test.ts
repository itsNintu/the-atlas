import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {readExperience,readTurn,responseTurn} from "../src/companion-cues.ts";
import {achievement} from "../src/companion-speech.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false};
const shopping=[
  "I got a promotion code.", "We received an offer code for the spring sale.",
  "I just received a promotion-code voucher.", "I got the promotion coupon in my email.",
  "We finally got the grant application form.", "I got the job posting by email.",
];
const questions=[
  "I got promoted?", "I got the job?", "We won the race?", "I received a grant?",
  "I think I got the job.", "I guess I earned the prize.",
  "I got promoted, my friend said.", "I won the relay, my cousin said.",
];
const regret=[
  "I got promoted. I wish I hadn't.", "I got promoted but I wish I had not.",
  "I earned a promotion, and I regret it.", "I got the job. I wish I hadn't taken it.",
  "I got promoted. I wish I hadn't been promoted.", "I won! I wish I had not done it.",
  "I got promoted. They fired me.", "I got the job but I didn't want it.",
  "I just won a prize. I regret accepting it.", "I got promoted. I'm unhappy about it.",
  "I got promoted. I am not happy about it.", "I got the job. They rescinded it.", "I got promoted. My promotion was withdrawn.",
];

test("inferred joy needs an announced achievement the speaker still welcomes",async()=>{
  const f=companionFixture();
  try {
    for (const q of shopping) expect(achievement(q.toLowerCase().slice(0,-1)),q).toBe(false);
    for (const q of [...shopping,...questions,...regret]) {
      for(const turn of [readTurn(q),readExperience(q,"user","wren"),responseTurn(q)])
        expect(turn.cues,q).not.toContain("joy");
      const p=await f.recall(q,at(3),owner);
      expect(p.companion?.response.posture,q).toBe(regret.includes(q)?"listen":"task");
      expect(p.companion?.response.celebration,q).toBeUndefined();
      expect(p.agent_context!+atlasTurnInstructions(p as AtlasPacket),q).not.toMatch(/Share the(?:ir)? (?:delight|pleasure)/);
    }
  } finally { f.store.close() }
});

test("a clipped positive fragment cannot restore joy vetoed by the rest of an account",()=>{
  const f=companionFixture();
  try {
    const {decision,e}=f.seed("report",at(1),"I got promoted. I wish I hadn't.");
    expect(companionEpisodeAllowed({...decision,object:"I got promoted."},e)).toBe(false);
    expect(readExperience("I got promoted. I hate it.","user","wren").cues).toEqual(["aversion"]);
    expect(readExperience("I got promoted.","user","wren").cues).toEqual(["joy"]);
  } finally { f.store.close() }
});

test("preserve genuine milestones, explicit feelings, other speakers and immediate requests",async()=>{
  const f=companionFixture();
  try {
    for (const q of [
      "I got promoted!", "We won the race!", "I got a promotion at work!", "I finally earned my first promotion.",
      "I received an offer from the studio.", "I got a promotion code and I'm delighted.",
      "I got the scholarship application form and I won the race!",
      "I got promoted. I wish I hadn't misplaced the forms.", "I got the job. My brother regrets it.",
      "I got the job! My friend said “I wish I hadn't.”", "I won the race! Do you remember how I trained?",
    ]) {
      expect(responseTurn(q).cues,q).toContain("joy");
      expect((await f.state(q,at(3),owner)).response.posture,q).toBe("celebrate");
    }
    const qualifier="I got promoted! I'm happy, but I wish I hadn't taken it.";
    expect(readExperience(qualifier,"user","wren").cues).toContain("joy");
    expect((await f.state(qualifier,at(3),owner)).response.posture).toBe("listen");
    const mixed="I got promoted. I'm thrilled and worried about it.";
    expect(responseTurn(mixed)).toMatchObject({contrasting:true,cues:["joy","anxiety"]});
    expect((await f.state(mixed,at(3),owner)).response.posture).toBe("mixed");
    for(const [end,posture] of [["Just listen.","listen"],["Should I decline?","advise"],
        ["Please help me turn it down.","advise"],["Could you help me draft a response?","advise"],
        ["I need my space.","respect_boundary"],["Goodbye.","let_go"]]) {
      const q="I got promoted. I wish I hadn't. "+end;
      expect((await f.state(q,at(3),owner)).response.posture,q).toBe(posture);
    }
  } finally { f.store.close() }
});
