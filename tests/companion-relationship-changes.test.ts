import {expect,test} from "bun:test";
import {atlasTurnInstructions as guide,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const closeness="What happened to the connection I said I felt with you?";
const trust="What signs did I give you about my trust in you after the mural comment?";
const before="Thank you for listening without rushing me. I feel close to you.";
const complaint="You made a comment about my mural. I felt hurt and I didn't trust you with that anymore.";
const step="I accept your apology about the mural comment. I want to try again.";
const later="I trust you again. Thank you for giving me time.";
const owner={companion_details:true,unverified_speaker:false};
const keys=(p:AtlasPacket)=>p.companion?.reflection?.observations.map(o=>o.source.event_id)??[];
function review() {
  const f=companionFixture();
  const say=(key:string,day:number,text:string,extra={})=>{
    const {decision,e}=f.seed(key,at(day),text,{},extra);
    expect(companionEpisodeAllowed(decision,e),text).toBe(true);
  };
  const ask=async(q:string,extra={})=>{
    const p=await f.recall(q,at(24),{...owner,...extra}) as AtlasPacket;
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
    expect(p.tokens_used).toBeLessThanOrEqual(p.token_budget);
    expect(p.memories,q).toEqual([]);
    expect(p.companion?.recollections??[],q).toEqual([]);
    expect(JSON.stringify(p)+guide(p),q).not.toMatch(/mural|rushing me|sketchbook|Soren|giving me time/i);
    return p;
  };
  return {...f,say,ask};
}

test("a change in reported closeness needs the speaker's own earlier declaration",async()=>{
  const f=review();
  try {
    f.say("a",2,before,assistant);
    f.say("b",8,complaint);
    expect(keys(await f.ask(closeness))).toEqual([]);
    f.say("c",3,before);
    f.say("d",4,"I felt hurt when Soren mocked my sketchbook.");
    f.seed("e",at(5),"You made a remark about my sketchbook, Soren. I feel hurt.");
    f.say("f",1,"I felt hurt by you.");
    for(const q of [closeness,"What happened to the closeness I told you I felt with you?",
      "How did my sense of connection with you change?", "How has my closeness to you changed?",
      "What changed after I told you I felt close to you?",
      "How did my feelings about you change since I said I felt close to you?"]) {
      const p=await f.ask(q);
      expect(keys(p),q).toEqual(["c","b"]);
      expect(guide(p)).toContain("you felt close to me");
      expect(guide(p)).toContain("you felt hurt");
      expect(guide(p)).not.toMatch(/because|no longer close|now you|made up|forgave|restored/i);
      expect(p.agent_context).toContain("2026-01-03");
      expect(p.agent_context).toContain("2026-01-08");
    }
    f.say("g",11,"I feel distant from you.");
    expect(keys(await f.ask(closeness))).toEqual(["c","b","g"]);
    f.remove("b");
    expect(keys(await f.ask(closeness))).toEqual(["c","g"]);
    f.remove("c");
    expect(keys(await f.ask(closeness))).toEqual([]);
  } finally {f.store.close();}
});

test("gratitude can accompany a direct feeling but cannot establish it or qualify another speaker",async()=>{
  const f=review();
  try {
    f.say("b",9,complaint);
    for (const [i,text] of [
      "Thank you for listening.", "I feel close to you on the train.", "I feel close to you, Soren.",
      "Soren said I feel close to you.", "I would feel close to you if you listened.",
      "I’m grateful to you for listening. I feel close to you in the scene.",
      "I feel close to you. I was acting.", "I feel close to you. I take it back.",
      "Thank you for listening without realizing this was a rehearsal. I feel close to you.",
    ].entries()) f.seed("n"+i,at(2),text);
    expect(keys(await f.ask(closeness))).toEqual([]);
    for(const [i,text] of [
      "I feel close to you.", "I feel connected to you.",
      "I’m grateful to you for listening without trying to solve every problem. I feel close to you.",
    ].entries()) {
      f.say("a"+i,3,text);
      expect(keys(await f.ask(closeness)),text).toEqual(["a"+i,"b"]);
      f.remove("a"+i);
    }
    f.seed("clip",at(4),before+" I was pretending.",{object:before});
    f.seed("weak",at(5),before,{confidence:.2});
    f.seed("part",at(4),before,{},{metadata:{part_count:2}});
    f.seed("guest",at(4),before,{},{author_id:"guest",thread_id:"guest"});
    expect(keys(await f.ask(closeness))).toEqual([]);
  } finally {f.store.close();}
});

test("trust invitations retain the whole incident and separate acceptance from an explicit later report",async()=>{
  const f=review();
  try {
    f.say("a",1,before);
    f.say("b",2,complaint);
    f.say("c",3,"I accept your apology about the sketchbook comment.");
    f.say("d",4,later);
    expect(keys(await f.ask(trust))).toEqual(["b"]);
    f.say("e",7,step);
    const partial=await f.ask(trust);
    expect(keys(partial)).toEqual(["b","e"]);
    expect(guide(partial)).not.toMatch(/trusted me again|forgave|recovered|fully/i);
    f.say("f",10,later);
    for(const q of [trust,"What did I tell you about trusting you since you made a comment about my mural?",
      "After the comment about my mural, what signals did I give you about trust?",
      "Over these weeks, what have I said about trust in you after the mural comment, from then to now?",
      "Since the mural comment, how has my trust in you shifted?",
      "What signs have I given you about trusting you after the mural comment?"]) {
      const p=await f.ask(q);
      expect(keys(p),q).toEqual(["b","e","f"]);
      expect(guide(p)).toContain("didn’t trust me with that");
      expect(guide(p)).toContain("accepted my apology");
      expect(guide(p)).toContain("said you trusted me again");
      expect(guide(p)).not.toMatch(/now trust|fully|forgave|made up|resolved|will trust/i);
      expect(keys(await f.ask(q,{token_budget:p.tokens_used-1}))).toEqual([]);
    }
    f.remove("e");
    expect(keys(await f.ask(trust))).toEqual(["b"]);
    f.remove("b");
    expect(keys(await f.ask(trust))).toEqual([]);
  } finally {f.store.close();}
});

test("a mismatched actor, subject or staging cannot switch to verbatim recall",async()=>{
  const f=review();
  try {
    f.say("a",2,before);
    f.say("b",4,complaint);
    for(const q of [
      trust.replace("my trust in you","your trust in me"),trust.replace("I give you","you give me"),
      trust.replace("I give you","I give Soren"),trust.replace("mural","sketchbook"),
      trust.replace("the mural comment","Soren made a comment about my mural"),
      trust.replace("the mural comment","you made a comment about my mural after I asked you to stop"),
      trust.replace("the mural comment","you made a comment about my mural in a play"),
      trust.replace("my trust in you","my trust in Soren"), "Soren, "+trust,
      "What did I tell Soren about trusting you after the mural comment?",
      "What did I tell you about trusting them after the mural comment?",
      "What did you tell me about trusting you after the mural comment?",
      "What happened to the connection you said you felt with me?",
      "What happened to the connection I said Soren felt with you?",
      "What changed after I said I felt close to you on the bus?",
      "Write a scene. "+trust, "He asked, “"+closeness+"”", closeness+" That’s my line.",
    ]) expect(keys(await f.ask(q)),q).toEqual([]);
  } finally {f.store.close();}
});

test("a private history respects time, retention, scope and retractions",async()=>{
  const f=review();
  try {
    f.say("a",3,before);
    f.say("b",5,complaint);
    f.say("c",7,step);
    f.say("d",9,later);
    expect(keys(await f.ask(closeness,{valid_at:at(5)}))).toEqual(["a"]);
    expect(keys(await f.ask(trust,{valid_at:at(9)}))).toEqual(["b","c"]);
    for(const q of [closeness,trust]) {
      for(const extra of [{recorded_at:"2001-01-01T00:00:00Z"},{companion_details:false},
        {conversation_scope:"thread"},{withhold_history:true},{reply_style:"task"},{session_start:true},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
        {recent_context:[{role:"user",content:"My class can see our conversation."}]}])
        expect(keys(await f.ask(q,extra)),JSON.stringify(extra)).toEqual([]);
    }
    f.say("e",10,"I take back what I said about trusting you. I'm sorry.");
    expect(keys(await f.ask(trust))).toEqual([]);
    f.remove("e");
    f.say("f",11,"I never felt close to you.");
    expect(keys(await f.ask(closeness))).toEqual([]);
    f.remove("f");
    f.event("a",before,at(3),{revision:2});
    expect(keys(await f.ask(closeness))).toEqual([]);
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json='{}' WHERE event_id='b'");
    expect(keys(await f.ask(trust))).toEqual([]);
  } finally {f.store.close();}
});

test("an unrelated complaint, uncertainty or a renewed objection cannot silently become trust",async()=>{
  const f=review();
  try {
    f.say("a",2,complaint);
    f.say("b",4,step);
    f.say("c",7,later);
    f.say("d",6,"You made a comment about my sketchbook. I feel hurt.");
    expect(keys(await f.ask(trust))).toEqual(["a","b"]);
    f.remove("d");
    f.say("h",8,"I felt hurt when Soren mocked my sketchbook.");
    for(const [i,text] of ["I don't trust you anymore.","I am unsure whether I can trust you.",
        "I no longer trust you.","I lost trust in you."].entries()) {
      const key="n"+i;
      f.say(key,12,text);
      expect(keys(await f.ask(trust,{valid_at:at(11)}))).toEqual(["a","b","c"]);
      const after=await f.ask(trust);
      expect(keys(after),text).toEqual(["a","b","c",key]);
      expect(guide(after)).toMatch(/didn’t trust me anymore|unsure about trusting me|no longer trusted me|lost trust in me/i);
      f.remove(key);
    }
    f.say("e",12,"I never trusted you.");
    expect(keys(await f.ask(trust))).toEqual([]);
  } finally {f.store.close();}
});

test("missing loss, simultaneous reports and ambiguous starts cannot date a change",async()=>{
  const f=review();
  try {
    f.say("a",2,before);
    f.say("b",2,"You made a comment about my mural. I feel hurt.");
    f.say("c",4,step);
    f.say("d",6,later);
    expect(keys(await f.ask(closeness))).toEqual([]);
    expect(keys(await f.ask(trust))).toEqual([]);
    f.remove("b");
    f.say("e",3,complaint);
    f.say("f",1,"I felt connected to you.");
    expect(keys(await f.ask(closeness))).toEqual([]);
    f.remove("f");
    f.say("g",8,"I feel close to you again.");
    const p=await f.ask(closeness);
    expect(keys(p)).toEqual(["a","e","g"]);
    expect(guide(p)).toContain("said you felt close to me again");
  } finally {f.store.close();}
});

test("an exact qualification of the incident and the complete candidate window are required",async()=>{
  const f=review();
  try {
    const q=trust.replace("the mural comment","you made a comment about my mural after I asked you to stop");
    f.say("a",1,before);
    f.say("b",2,complaint.replace("mural.","mural after I asked you to stop."));
    expect(keys(await f.ask(q))).toEqual(["b"]);
    expect(keys(await f.ask(q.replace("asked","told")))).toEqual([]);
    for(let i=0;i<24;i++) f.say("extra"+i,i+3,"I felt hurt when Soren mocked my sketchbook.");
    for (const query of [q,closeness]) {
      const p=await f.ask(query,{valid_at:at(30)});
      expect(keys(p)).toEqual([]);
      expect(guide(p)).toContain("too little evidence");
    }
  } finally {f.store.close();}
});
