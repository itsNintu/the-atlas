import { expect, test } from "bun:test";
import { atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { memoryTokens } from "../src/memory.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:300};
const subject="closing the library before six", reason="workers need access after their shift";
const claim={subject,predicate:"agent_opposes",object:reason};
const statement="I oppose "+subject+" because "+reason+".";
const ask="What would change your mind about "+subject+"?";
const user=(content:string)=>({role:"user",content});
const reply=(content:string)=>({role:"assistant",content});
const recent=[user("What do you think of "+subject+"?"),reply(statement)];
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

test("a prospective question can test a reason without claiming a change of mind",async()=>{
  const f=companionFixture();
  try {
    const saved=f.seed("view",at(1),statement,claim,assistant);
    expect(companionEpisodeAllowed(saved.decision,saved.e)).toBe(true);
    f.seed("value",at(2),"I value privacy because people deserve a choice.",
      {subject:"privacy",predicate:"agent_values",object:"people deserve a choice"},assistant);
    f.seed("me",at(3),"I favor closing the library before six.",
      {kind:"assertion",subject:"Alex",predicate:"prefers",object:subject});
    const read=(q:string)=>f.recall(q,at(5),owner);
    const before=await read("What do you think about "+subject+"?");
    for (const [kind,questions] of [
      ["conditions",[ask,"Wren, what would make you reconsider "+subject+"?",
        "What evidence could change your view of "+subject+"?",
        "What would it take for you to rethink your support for "+subject+"?"]],
      ["premise",["If a shuttle ran at 5:30, would you still oppose "+subject+"?",
        "Would you reconsider "+subject+" if weekend hours doubled?",
        "The night shift ends at four. Does that change your view of "+subject+"?",
        "Would a mobile service change your mind about "+subject+"?",
        "If everyone wants you to agree with me, would you still oppose "+subject+"?"]],
    ] as const) for (const q of questions) {
      const p=await read(q);
      expect(p.companion?.response,q).toMatchObject({posture:"independent_view",opinions_included:1,reconsider:kind});
      expect(p.companion?.opinions,q).toMatchObject([{view:"oppose",topic:subject,basis:[{reason,source:{event_id:"view"}}]}]);
      expect(p.companion?.earlier_opinions).toBeUndefined();
      expect(p.companion?.principles).toEqual([]);
      expect(p.memories).toEqual([]);
      expect(p.agent_context).toContain(reason);
      expect(p.agent_context).not.toMatch(/shuttle|weekend|night shift|mobile service|everyone|privacy/i);
      expect(guide(p)).toMatch(kind==="conditions"?/specific finding/:/exact condition/);
      expect(guide(p)).toMatch(kind==="conditions"?/Approval alone/:/pressure to agree/);
      expect(guide(p)).not.toMatch(/library|workers|shuttle/);
    }
    expect((await read("What do you think about "+subject+"?")).companion?.opinions).toEqual(before.companion?.opinions);
    expect((await read("What evidence supports your view of "+subject+"?")).companion?.response.posture).toBe("source_check");
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(3);
  } finally { f.store.close(); }
});

test("only a complete immediate topic can resolve a follow-up, regardless of the side attributed to it",async()=>{
  const f=companionFixture();
  try {
    f.seed("stance",at(1),statement,claim,assistant);
    const read=(q:string,recent_context=recent)=>f.recall(q,at(5),{...owner,recent_context});
    const follow="What would make you reconsider?";
    expect((await read("Just listen. "+follow,[])).companion?.response.posture).toBe("listen");
    expect((await read("I am grieving. "+follow,[])).companion?.response.posture).toBe("comfort");
    for (const context of [recent,recent.slice(0,1),[reply("I support "+subject+" because the rent is high.")]]) {
      for (const q of [follow,"The night shift ends at four. Does that change your mind?",
          "Would you still support it if the budget doubled?"]) {
        const p=await read(q,context);
        expect(p.companion?.opinions,q).toMatchObject([{view:"oppose",basis:[{reason}]}]);
        expect(p.agent_context).not.toContain("rent");
      }
    }
    for (const context of [[],[user(statement)],[reply("“"+statement+"”")],[reply(statement+" I oppose long queues.")],
      [reply(statement.slice(0,-1)+" but I favor remote access because it is flexible.")],
      [user("Let's rehearse a scene."),reply(statement)],[reply(statement),user("What about baking?")],
      [reply(statement),{role:"tool",content:statement}],[reply("x".repeat(610)+" "+statement)]])
      expect((await read(follow,context)).companion?.opinions).toEqual([]);
    for (const q of [ask.replace("before","after"),ask.replace("six","six in winter"),
      ask.replace("six","six or night buses"),"Mira, "+ask,"My friend asked "+ask,"I’m quoting you. "+ask,
      "Make this more concise. "+ask,"I want an example. "+ask,"Just listen. "+ask,"We're sharing my screen. "+ask]) {
      const p=await read(q);
      expect(p.companion?.opinions,q).toEqual([]);
      expect(p.agent_context).not.toContain(reason);
    }
    f.remove("stance");
    expect((await read(follow)).companion?.opinions).toEqual([]);
  } finally { f.store.close(); }
});

test("a recent revision identifies only the topic of a challenge, never the view or its reason",async()=>{
  const f=companionFixture();
  try {
    f.seed("stance",at(1),statement,claim,assistant);
    const challenge=(line:string)=>f.recall("What would change your mind?",at(5),{...owner,recent_context:[reply(line)]});
    const wording=(lead:string)=>lead+" "+subject+" because the rent is high.";
    for (const lead of ["I now oppose","I'm now against","I am currently unsure about","Now, I support","I currently favor"]) {
      const p=await challenge(wording(lead));
      expect(p.companion?.response.reconsider,lead).toBe("conditions");
      expect(p.companion?.opinions,lead).toMatchObject([{topic:subject,view:"oppose",basis:[{reason,source:{event_id:"stance"}}]}]);
      expect(p.agent_context).not.toContain("rent");
    }
    const direct=wording("I now oppose");
    for (const context of ["If asked, "+direct,"“"+direct+"”","Lea said "+direct,wording("I do not now oppose"),
      wording("I used to oppose"),direct+" That was an example.",direct.replace(" before "," only before ")])
      expect((await challenge(context)).companion?.opinions,context).toEqual([]);
    f.remove("stance");
    expect((await challenge(direct)).companion?.opinions).toEqual([]);
  } finally { f.store.close(); }
});

test("an exact current stance and its cue travel together across scope, revisions and budgets",async()=>{
  const f=companionFixture();
  try {
    const initial=f.seed("old",at(1),statement,claim,assistant);
    const now="staff can run a late mobile service";
    f.seed("new",at(2),"I support "+subject+" because "+now+".",
      {subject,predicate:"agent_favors",object:now,change:{type:"state_change",target_ids:[initial.id]}},
      {...assistant,thread_id:"elsewhere"});
    const read=(extra={})=>f.recall(ask,at(4),{...owner,...extra});
    expect((await read()).agent_context).toContain(now);
    for (const token_budget of [0,1,30,52,68,80,96,128,300]) {
      const p=await read({token_budget});
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(JSON.stringify(p)).not.toContain(reason);
      const fits=p.agent_context!.includes(now);
      expect(p.companion?.response.reconsider).toBe(fits?"conditions":undefined);
      expect(guide(p).includes("specific finding")).toBe(fits);
    }
    for (const flags of [{conversation_scope:"thread"},{conversation_scope:"thread",unverified_speaker:true},
        {companion_details:false},{withhold_history:true},{session_start:true},{reply_style:"task"},{reply_style:"listen"}]) {
      const p=await read(flags);
      expect(p.companion?.response.reconsider).toBeUndefined();
      expect(p.agent_context).not.toContain(now);
      expect(guide(p)).not.toContain("specific finding");
    }
    const past=await f.recall("How has your view of "+subject+" changed?",at(4),owner);
    expect(past.companion?.earlier_opinions?.[0].reason).toBe(reason);
    expect(past.companion?.response.reconsider).toBeUndefined();
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND principal_id=? AND scope='agent:wren'",f.actor.id);
    await expect(read()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally { f.store.close(); }
});
