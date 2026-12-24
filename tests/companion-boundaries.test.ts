import { expect, test } from "bun:test";
import { readExperience, readTurn, responseTurn } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";
import { atlasReplyStyles } from "../plugins/atlas-companion/client.ts";

test("spoken limits stop retrieval before host style or a new session can surface history",async()=>{
  const cases=(await Bun.file(import.meta.dir+"/../scripts/fixtures/companion-dialogue-field.tsv").text())
    .trimEnd().split("\n").filter(row=>row.startsWith("respect_boundary\t")).map(row=>row.split("\t")[1]);
  expect(cases).toHaveLength(16);
  const f=companionFixture();
  try {
    f.seed("relationship",at(1),"I trust you.");
    f.seed("office",at(2),"I work at Teal Studios.",{subject:"Alex",predicate:"works_at",
      object:"Teal Studios",kind:"assertion",scope:"user:alex"});
    const queryAboutWork="Where do I work?";
    for (const query of cases) for (const reply_style of [undefined,...atlasReplyStyles]) {
      for (const session_start of [false,true]) {
        const packet=await f.recall(query,at(4),{companion_details:true,unverified_speaker:false,
          reply_style,session_start,embedding_wait_ms:undefined,recent_context:[{role:"user",content:queryAboutWork}]});
        expect(packet.companion?.response.posture,query).toBe("respect_boundary");
        expect(packet.companion?.response.style_source,query).toBeUndefined();
        expect(packet.companion?.grounding.sources,query).toEqual([]);
        expect(packet.retrieval,query).toMatchObject({candidates_examined:0,semantic_status:"not_requested"});
        expect(packet.memories,query).toEqual([]);
        expect(packet.agent_context,query).not.toContain("Teal Studios");
      }
    }
    expect((await f.recall(queryAboutWork)).context).toContain("Teal Studios");
  } finally { f.store.close(); }
});

test("a person can name just one detail or response they want left out",()=>{
  for (const query of [
    "I’m happy to discuss the move. Where I live is a detail I would prefer to skip.",
    "When I got married is something I'd rather not mention.",
    "I trust you, but my dating life is private.",
    "I'd rather keep who I'm dating to myself, thanks.",
    "I know you want to know why I left, but I'll keep that one for myself.",
    "I keep certain things between me and my partner. Please respect that.",
    "I don't want to tell you where I grew up.",
    "I’d like to chat about work. My salary is off the table.",
    "I’m fine with a joke. Jokes about how I talk are off limits.",
    "Could we talk about the wedding without bringing up my divorce?",
    "Could we leave the topic of dating alone for now?",
    "Please leave my mother out of our conversations unless I bring her up.",
    "This is getting too personal for me.",
    "No nicknames for me please, even the nice ones.",
    "Keep our chats friendly, please.",
    "I'm opting out of those weekly check-ins.",
    "Riley, when I mention my grief I’d like you to ask before giving me suggestions.",
    "Could you check with me before offering advice?",
  ]) expect(responseTurn(query,undefined,"riley"),query).toEqual({intent:"control",cues:["boundary"],direct:true});
});

test("descriptions, reported speech and editing requests retain their own readings",()=>{
  for (const query of [
    "My repository is private. How do I add a collaborator?",
    "The offer is off the table. Find a synonym for rescinded.",
    "Please leave the subject of this email alone.",
    "No nicknames on the badges, please.",
    "I know you're curious about what I bought but I'll keep that one for myself.",
    "I’m opting out of the daily check-ins with my manager.",
    "Toni, when I mention my grief I’d like you to ask before giving me suggestions.",
    "No nicknames for me, Toni.",
    "My dad wants me to ask before giving advice.",
    "I need to ask before offering advice.",
    "You were right to ask before giving me exercises to do.",
    "What I share on the company drive is private.",
    "My salary isn't private.",
    "Is my address private?",
    "She told me, “My address is private.”",
    "No nicknames for me. That’s what my brother said.",
    "I’m drafting a letter to my sister. No nicknames for me.",
    "Let's rehearse this conversation. Who I'm dating is private.",
    "My age is private. Could you translate that into French?",
    "My age is off limits. Is that grammatically correct?",
    "I use tabs to indent. I'd like you to respect that here.",
  ]) expect(responseTurn(query,undefined,"riley").intent,query).not.toBe("control");
  expect(responseTurn("I trust you. Thanks for asking before giving me advice.").cues).toContain("trust");
  expect(responseTurn("He said “My age is private.” I’m sad.").cues).toContain("sadness");
  expect(responseTurn("I'm not safe. Please skip the nicknames.").intent).toBe("distress");
});

test("a direct limit quiets one read, even with a style suggestion and matching personal history",async()=>{
  const f=companionFixture();
  try {
    const trust="I trust you, but my home address is private.";
    expect(readTurn(trust)).toMatchObject({intent:"connect",cues:["trust"]});
    expect(readExperience(trust,"user","wren")).toMatchObject({intent:"connect",cues:["trust"]});
    f.seed("trust",at(1),"I trust you.");
    f.seed("home",at(2),"I live in Silver Pines.",{subject:"Alex",predicate:"lives_in",
      object:"Silver Pines",kind:"assertion",scope:"user:alex"});
    const question="Where do I live?";
    const before=await f.state("Hello");
    for (const reply_style of [undefined,"task","celebrate","independent_view"]) {
      const query=question+" "+trust;
      const packet=await f.recall(query,at(4),{companion_details:true,unverified_speaker:false,
        reply_style,session_start:true,embedding_wait_ms:undefined,recent_context:[{role:"user",content:question}]});
      expect(packet.companion!.response).toMatchObject({posture:"respect_boundary",included:true});
      expect(packet.companion!.response.style_source).toBeUndefined();
      expect(packet.companion!.grounding.sources).toEqual([]);
      expect(packet.retrieval).toMatchObject({candidates_examined:0,semantic_status:"not_requested"});
      expect(packet.context).toBe("");
      expect(packet.memories).toEqual([]);
      expect(packet.agent_context).not.toMatch(/Silver Pines|trust|address/i);
    }
    expect(await f.state("Hello")).toEqual(before);
    expect((await f.recall(question)).context).toContain("Silver Pines");
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(2);
  } finally {f.store.close();}
});
