import {expect,test} from "bun:test";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const brief=(when:string)=>"When "+when+", please keep your replies brief.";

const occasions=[
  {
    broad:"I'm tired",specific:"I'm tired after school",
    reports:[
      "I'm tired after school and I haven't started my homework.",
      "Wren, I feel tired after school, but I still have a long walk home.",
      "I’m exhausted after school today and there’s a stack of dishes in the sink.",
    ],
    others:["I'm tired at school and I have another class.", "I'm tired after school practice.", "I'm tired before school."],
  },{
    broad:"I'm nervous",specific:"I'm nervous about a recital",
    reports:[
      "I’m nervous about tonight’s recital.",
      "I'm nervous about this afternoon's recital.",
      "I'm nervous about this recital.",
      "I'm getting nervous about tomorrow's recital. Even the first piece feels hard.",
      "I feel anxious about today's recital and I haven't finished practicing.",
    ],
    others:["I'm nervous about tomorrow's recital recording.", "I'm nervous about my friend's recital.",
      "I'm nervous about tomorrow's interview.", "I'm nervous about tomorrow's first recital.", "I'm nervous about this."],
  },{
    broad:"I'm nervous about a recital",specific:"I'm nervous about tomorrow's recital",
    reports:["I’m nervous about tomorrow’s recital.", "I'm worried about tomorrow's recital and I still have a cold."],
    others:["I'm nervous about today's recital.", "I'm nervous about tonight's recital.", "I'm nervous about my recital."],
  },
];

// An authored request is independently approved. The worker processes the
// later withdrawal without a claim, leaving only the private marker.
for (const {broad,specific,reports,others} of occasions) {
  test("a narrower request and its retained refusal agree on "+specific,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(query:string,recent?:string)=>(await f.state(query,at(8),{
        ...owner,recent_context:recent?[{role:"assistant",content:recent}]:[],
      })).response.preference?.source.event_id;
      const check=async(expected:string|undefined,other:string)=>{
        for (const report of reports) {
          expect(await read(report),report).toBe(expected);
          expect(await read(report,"What's on your mind?"),report).toBe(expected);
        }
        for (const report of others) expect(await read(report),report).toBe(other);
      };
      const rule=parseSupport(brief(specific),"wren")!;
      for (const report of reports)
        expect(currentSupportConditions(report,"wren")?.map(supportScope),report).toContain(supportScope(rule));
      f.seed("wide",at(1),brief(broad),episode);
      await check("wide","wide");
      f.seed("specific",at(2),brief(specific),episode);
      await check("specific","wide");
      f.remove("specific");
      const job=f.event("stop","I withdraw my request for brief answers when "+specific+".",at(3)).job_id;
      expect(await f.worker.runOnce()).toBeTrue();
      const {event_pk,status}=f.store.one("SELECT event_pk,status FROM memory_jobs WHERE id=?",job);
      expect(status).toBe("succeeded");
      expect(f.store.one("SELECT count(*) n FROM memory_supports WHERE event_pk=?",event_pk).n).toBe(0);
      expect(f.store.one("SELECT count(*) n FROM memory_preference_sources WHERE event_pk=? AND withdrawal_key IS NOT NULL",event_pk).n).toBe(1);
      await check(undefined,"wide");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",event_pk).content).toBeNull();
      f.seed("again",at(4),brief(broad),episode);
      await check(undefined,"again");
      f.seed("new",at(5),brief(specific),episode);
      expect(await read(reports[0])).toBe("new");
      f.remove("new");
      expect(await read(reports[0])).toBeUndefined();
      f.remove("stop");
      expect(await read(reports[0])).toBe("again");
    } finally {f.store.close()}
  });
}

test("one recent subject can resolve a pronoun but cannot replace a direct object or supply a feeling",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(query:string,prior:string)=>(await f.state(query,at(9),{
      ...owner,recent_context:[{role:"user",content:prior}],
    })).response.preference?.source.event_id;
    f.seed("specific",at(1),brief("I'm nervous about a recital"),episode);
    const recital="I just mentioned tomorrow's recital.";
    const other="I just mentioned today's test.";
    expect(await read("I'm nervous about it.",recital)).toBe("specific");
    expect(await read("I'm nervous about tomorrow's recital.",other)).toBe("specific");
    expect(await read("I'm nervous about today's test.",recital)).toBeUndefined();
    expect(await read("I'm nervous about it.",recital+" "+other)).toBeUndefined();
    expect(await read("My brother is nervous about it.",recital)).toBeUndefined();
    expect(await read("It's tomorrow.",recital)).toBeUndefined();
    f.seed("wide",at(2),brief("I'm nervous"),episode);
    f.event("stop","I withdraw my request for when I'm nervous about a recital.",at(3));
    expect(await f.worker.runOnce()).toBeTrue();
    f.remove("specific");
    expect(await read("I'm nervous about it.",recital)).toBeUndefined();
    expect(await read("I'm nervous about it.",other)).toBe("wide");
  } finally {f.store.close()}
});

test("a reported line, a second subject, a correction or a current instruction prevents a match",async()=>{
  const f=companionFixture();
  try {
    f.seed("school",at(1),brief("I'm tired after school"),episode);
    f.seed("recital",at(2),brief("I'm nervous about a recital"),episode);
    for (const query of [
      "I’m tired after school and work.", "I'm tired after school and I'm tired after work.",
      "I'm tired after school, unless I can walk home.", "I'm tired after school and I feel fine now.",
      "I'm tired after school, but I want a detailed answer.", "I'm tired after school and I've changed my mind.",
      "My sister is tired after school and I have a long walk home.", "I'm tired after school, said Rae.",
      "I'm nervous about tomorrow's recital and an interview.", "I'm getting nervous about tomorrow's recital?",
      "Hi. I'm nervous about today's recital?", "I'm nervous about tomorrow's recital. Never mind.",
      "I'm nervous about tomorrow's recital. Actually I was wrong.",
      "I'm nervous about tonight's recital. I'm anxious about tomorrow's recital.",
      "I'm nervous about tomorrow's recital. I'm worried about the interview.",
      "I'm nervous about today's recital, but now I'm fine.", "I'm nervous about today's recital. Actually, it's the exam.",
      "I'm getting nervous about tonight's recital. I don't feel nervous anymore.",
      "I'm nervous about tonight's recital. Please go into detail.", "I'm nervous about tonight's recital. Just listen.",
      "I'm nervous about tonight's recital. I changed my mind.", "Mira, I'm nervous about tonight's recital.",
      "My friend is getting nervous about tomorrow's recital.", "I'm nervous about tomorrow's recital. That's her line.",
    ]) {
      const p=await f.recall(query,at(9),owner);
      expect(p.companion?.response.preference,query).toBeUndefined();
      expect(p.agent_context,query).not.toContain("Standing preference");
    }
    for(const request of [brief("I'm tired after school and work"),brief("I'm nervous about a recital and an interview")])
      expect(parseSupport(request,"wren"),request).toBeUndefined();
    expect((await f.state("I'm nervous about tomorrow's recital. My friend is nervous about an interview.",at(9),owner))
      .response.preference?.source.event_id).toBe("recital");
  } finally {f.store.close()}
});
