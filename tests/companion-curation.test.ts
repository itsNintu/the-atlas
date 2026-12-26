import { expect, test } from "bun:test";
import { atlasCompanion } from "../plugins/atlas-companion/client.ts";
import { App } from "../src/app.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { Inference, memoryPromptHash, type Decision, type MemoryInference } from "../src/inference.ts";
import { memoryTokens } from "../src/memory.ts";
import { extractPrompt,validateCandidateAssessments } from "../src/memory-reconciliation.ts";
import { at, assistant, companionFixture } from "./companion-fixture.ts";

// Hand-written contracts exercise MemoryWorker through all focused phases.
// No transport, model, or live classification accuracy is being simulated.
const topic = "seaside walks";
const question = "What do you think of seaside walks?";
const favor = { subject: topic, predicate: "agent_favors", object: "the fresh air clears my mind" };
const oppose = { subject: topic, predicate: "agent_opposes", object: "the cliffs are unstable" };
const trust = { subject: "Speaker", predicate: "shared_experience", object: "I trust you." };
const rupture = { ...trust, object: "You betrayed me." };
const meeting = { subject: "Blue outing", predicate: "meeting_place", object: "West pier" };
const pro = "I favor seaside walks because the fresh air clears my mind.";
const con = "I oppose seaside walks because the cliffs are unstable.";
const place = "The Blue outing meets at West pier.";
const residence = { subject: "guest_self", predicate: "lives_in", object: "Kyoto" };
const report = "I live in Kyoto.";
type Disposition = (incoming: Decision, prior: Decision) => string;

function pipeline(classify: Disposition = () => "unaffected") {
  const inputs: any[] = [];
  const audits: any[] = [];
  const audit = (choice: string) => ({
    choice, confidence: 1, model: "authored-contract", probabilities: {}, elapsed_ms: 0,
  });
  const inference: MemoryInference = {
    // A negative on truncated input cannot skip the unexamined middle.
    async audit(input) {
      audits.push(input);
      return audit(input.latest.content_truncated ? "noise" : "session_episode");
    },
    async routeGraphArea(input) { audits.push(input); return audit("uncertain"); },
    async auditRelationship(input) { audits.push(input); return audit("uncertain"); },
    async curate(input) {
      inputs.push(input);
      const event = input.event;
      const decisions: Decision[] = [];
      for (const [sentence, claim] of [[pro, favor], [con, oppose], [trust.object, trust],
          [rupture.object, rupture], [place, meeting], [report, residence]] as const) {
        if (!event.content.includes(sentence)) continue;
        decisions.push({ ...claim, scope: "agent:wren", kind: claim === meeting || claim === residence ? "assertion" : "episode",
          valid_from: event.occurred_at, valid_to: null, evidence_event_ids: [event.event_id],
          importance: 0.8, confidence: 0.9, object_entity: false });
      }
      return {decisions};
    },
    async resolveEntities(input) {
      inputs.push(input);
      const {subject, object} = input.incoming[0];
      return {identity: {subject, object, entity_aliases: []}, candidate_identities: []};
    },
    async reconcile(input) {
      inputs.push(input);
      const ids = input.candidates.map((c:any) => c.id);
      const assessments = input.candidates.map((c:any) => ({id:c.id, disposition:classify(input.incoming[0],c)}));
      return validateCandidateAssessments({assessments}, ids);
    },
    async embed() { return {vectors:[], model:"disabled"}; },
  };
  const f = companionFixture(":memory:",inference);
  const drain = async (limit = 24) => {
    for (let count=0; count<limit; count++) if (!await f.worker.runOnce()) return;
    throw new Error("Fixture did not drain");
  };
  return {...f, inputs, audits, drain};
}

function client(f: ReturnType<typeof pipeline>) {
  const app = new App(f.store);
  app.memory = f.memory;
  return atlasCompanion({ endpoint:"https://example.invalid/mcp", token:f.owner.token,
    companion:true, companion_curation:true, embedding_wait_ms:0, fetch:request => app.fetch(request) });
}

test("MCP messages can reach focused extraction, literal identity, reconciliation and a revisable private view", async () => {
  const f = pipeline((d,c) => d.predicate === oppose.predicate && c.predicate === favor.predicate
    ? "state_change" : "unaffected");
  try {
    const atlas = client(f);
    const thread_id = "outings";
    const read = () => atlas.beforeTurn({thread_id, query:question});
    const capture = (message_id:string, day:number, content:string) => atlas.remember({
      thread_id, messages:[{role:"assistant",message_id,occurred_at:at(day),content}],
    });
    expect((await capture("opening",1,pro+" "+place)).accepted).toBe(1);
    expect((await read()).companion?.opinions).toEqual([]);
    await f.drain();
    const first = await read();
    expect(first.companion?.opinions[0]).toMatchObject({topic, view:"favor"});
    expect(first.agent_context).toContain(favor.object);
    expect((await capture("change",4,con)).accepted).toBe(1);
    await f.drain();
    const second = await read();
    expect(second.companion?.opinions[0]).toMatchObject({topic, view:"oppose"});
    expect(second.agent_context).toContain(oppose.object);
    expect(second.agent_context).not.toContain(favor.object);
    expect((await f.state(question, at(2))).opinions).toEqual([]);
    const sameGuest = {thread_id, conversation_scope:"thread", unverified_speaker:true};
    expect((await f.state(question, at(2),sameGuest)).opinions[0].view).toBe("favor");
    expect((await atlas.beforeTurn({thread_id,query:"Blue outing meeting place"})).context).toContain("West pier");
    expect(f.store.all("SELECT status FROM memory_jobs")).toEqual([{status:"succeeded"}, {status:"succeeded"}]);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_reconciliations").n).toBe(3);
    const extraction = f.inputs.filter(i => !i.phase);
    expect(extraction).toHaveLength(2);
    for (const input of extraction) {
      expect(input.event).toMatchObject({agent_id:"wren",author_id:"agent:wren",role:"assistant"});
      expect(input.system_prompt).toBe(extractPrompt(true,"assistant"));
      expect(input.system_prompt).toContain("agent_favors");
      expect(input.jev.admission).toBe("session_episode");
    }
    expect(f.inputs.some(i => i.task_schema === "atlas-identity-v1")).toBe(true);
    expect(f.inputs.some(i => i.task_schema === "atlas-reconciliation-v2")).toBe(true);
    for (const input of f.inputs) expect(memoryTokens(JSON.stringify(input))).toBeLessThanOrEqual(4096);
    expect((await atlas.forget({thread_id,message_ids:["change"]})).deleted).toBe(1);
    expect((await read()).companion?.opinions).toEqual(first.companion!.opinions);
    expect((await atlas.forget({thread_id,message_ids:["opening"]})).deleted).toBe(1);
    expect((await read()).companion?.opinions).toEqual([]);
    expect(f.store.one("SELECT COUNT(*) n FROM memories").n).toBe(0);
  } finally { f.store.close(); }
});

test("a short MCP continuation cannot turn a fictional monologue into the agent's experience or view", async () => {
  const f = pipeline();
  try {
    const atlas = client(f);
    const thread_id = "outings";
    const first = ("Here is a fictional scene. "+"A boat drifted past. ".repeat(4500)).slice(0,90_000);
    const tail = pro+" "+trust.object;
    const receipt = await atlas.remember({thread_id,messages:[
      {message_id:"long",role:"assistant",occurred_at:at(1),content:first+tail},
    ]});
    expect(receipt.results[0]).toMatchObject({status:"accepted",parts:2});
    await f.drain(64);
    expect(f.inputs.some(input => !input.phase && input.event.content === tail)).toBe(true);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_jobs WHERE status='succeeded'").n).toBe(2);
    expect(f.store.one("SELECT COUNT(*) n FROM memories").n).toBe(0);
    const packet = await atlas.beforeTurn({thread_id,query:question});
    expect(packet.companion?.opinions).toEqual([]);
    expect(packet.companion?.grounding.independent_experiences).toBe(0);
  } finally { f.store.close(); }
});

test("a later fragment retains the original speaker and respects earlier fiction and storage boundaries", async () => {
  const middle = "A day at the harbor with a calm orange evening light. ".repeat(115);
  for (const [prefix,phrase,claim,author,eligible] of [
    ["",pro,favor,assistant,true],
    ["",trust.object,trust,{},true],
    ["Here is a fictional scene. ",pro,favor,assistant,false],
    ["Here is a fictional scene. ",trust.object,trust,{},false],
    ["Do not remember this. ",trust.object,trust,{},false],
  ] as const) {
    const f = pipeline();
    try {
      f.event("long",prefix+middle+phrase,at(1),author);
      const e = f.store.one("SELECT * FROM memory_events");
      expect(companionEpisodeAllowed({...claim,kind:"episode",scope:"agent:wren",object_entity:false},e)).toBe(eligible);
      await f.drain();
      const inputs = f.inputs.filter(i => !i.phase);
      expect(inputs.length).toBeGreaterThan(1);
      expect(inputs.at(-1).event.content).toContain(phrase);
      expect(inputs.every(i => i.jev.source_excerpt_truncated)).toBe(true);
      expect(f.store.one("SELECT status FROM memory_jobs").status).toBe("succeeded");
      const state = await f.state(question);
      expect(state.opinions.length + state.grounding.independent_experiences, prefix+phrase).toBe(Number(eligible));
      expect(f.store.one("SELECT COUNT(*) n FROM memories").n).toBe(Number(eligible));
    } finally { f.store.close(); }
  }
});

test("a user's reaction cannot rewrite an assistant opinion, even via an out-of-window disposition", async () => {
  for (const disposition of ["correction","retraction","duplicate","state_change","conflict","superseded",
      "later_retraction","later_correction","later_state_change"]) {
    const f = pipeline();
    try {
      const later = disposition.startsWith("later_");
      const prior = f.seed("view",at(later ? 4 : 1),pro,favor,assistant);
      const initial = (await f.state(question)).opinions;
      expect(initial[0].view).toBe("favor");
      const {job_id} = f.event("reaction",trust.object+" I dislike seaside walks.",at(2));
      const reconcile = f.worker.inference.reconcile;
      // Attempt an explicitly forged target, even if the worker correctly
      // withheld it from consideration. Exercise both directions in time.
      let supplied: string[] | undefined;
      f.worker.inference.reconcile = async input => {
        supplied = input.candidates.map((c:any) => c.id);
        const assessment = {id:prior.id, disposition, ...(later ? {effective_at:at(4)} : {})};
        return validateCandidateAssessments({assessments:[assessment]}, [prior.id]);
      };
      await f.worker.runOnce();
      expect(supplied,disposition).toEqual([]);
      expect(f.store.one("SELECT error_code FROM memory_jobs WHERE id=?",job_id).error_code,disposition)
        .toBe("curator_target_violation");
      expect(f.store.one("SELECT COUNT(*) n FROM memories").n).toBe(1);
      f.worker.inference.reconcile = reconcile;
      f.memory.retry(f.actor,"wren",job_id);
      await f.drain();
      const next = await f.state(question);
      expect(next.opinions,disposition).toEqual(initial);
      expect(next.grounding.independent_experiences).toBe(1);
      expect(f.store.all("SELECT * FROM memory_changes")).toEqual([]);
    } finally { f.store.close(); }
  }
});

test("direct extraction cannot update a different speaker or launder a private episode into an ordinary fact", () => {
  const f = pipeline();
  try {
    const prior = f.seed("view",at(1),pro,favor,assistant);
    f.event("reaction",trust.object+" "+place,at(2));
    const event = f.store.one("SELECT * FROM memory_events WHERE event_id='reaction'");
    const memory = {id:prior.id,...prior.decision};
    const candidate = {...memory,supports:f.memory.communicationSupport(memory)};
    const incoming = {...prior.decision,...trust,evidence_event_ids:["reaction"],valid_from:at(2)};
    const validate = (d:Decision) => f.worker.validate([d],event,["agent:wren"],[candidate]);
    expect(() => validate({...incoming,change:{type:"correction",target_ids:[prior.id]}}))
      .toThrow("Update target must be visible same-scope memory");
    expect(() => validate({...incoming,...meeting,kind:"assertion",derived_from:[prior.id]}))
      .toThrow("Consolidation must cite visible same-scope parents");
  } finally { f.store.close(); }
});

test("guest episodes are isolated before JEV, extraction and reconciliation, with same-thread corrections preserved", async () => {
  for (const sameThread of [false,true]) {
    const f = pipeline((d,c) => d.object === rupture.object && c.object === trust.object ? "correction" : "unaffected");
    try {
      const guest = {author_id:"mcp:user:unknown",thread_id:"one"};
      const prior = f.seed("first",at(1),trust.object,trust,guest);
      const state = () => f.state("Hello",at(4),{thread_id:"one"});
      const before = await state();
      expect(before.grounding.independent_experiences).toBe(1);
      f.event("second","I was wrong about trust. "+rupture.object,at(3),
        {...guest,thread_id:sameThread ? "one" : "two"});
      await f.drain();
      expect(f.store.one("SELECT COUNT(*) n FROM memory_jobs WHERE status='succeeded'").n).toBe(2);
      if (sameThread) {
        expect(f.store.all("SELECT target_id,type FROM memory_changes")).toEqual([{target_id:prior.id,type:"correction"}]);
      } else {
        for (const input of [...f.inputs,...f.audits]) {
          expect(JSON.stringify(input)).not.toContain(prior.id);
          expect(JSON.stringify(input)).not.toContain(trust.object);
        }
        expect(f.store.all("SELECT * FROM memory_changes")).toEqual([]);
        expect(await state()).toEqual(before);
        const other = await f.state("Hello",at(4),{thread_id:"two"});
        expect(other.grounding.independent_experiences).toBe(1);
      }
    } finally { f.store.close(); }
  }
});

test("identical private episodes at the same instant keep distinct speakers and anonymous threads", () => {
  const f = pipeline();
  try {
    const guest = {author_id:"mcp:user:unknown"};
    const ids = [{},assistant,{...guest,thread_id:"one"},{...guest,thread_id:"two"}].map((speaker,i) =>
      f.seed("voice-"+i,at(1),trust.object,trust,speaker).id);
    expect(new Set(ids).size).toBe(4);
    for (const [i,id] of ids.entries()) {
      expect(f.memory.support({id}).map(s=>s.event_id)).toEqual(["voice-"+i]);
    }
  } finally { f.store.close(); }
});

test("a guest cannot borrow owner facts as sources during any digestion phase",async()=>{
  const f=pipeline();
  try {
    const sentinel="Map cabinet eleven";
    const ownerItem=f.seed("host",at(1),"The Blue outing meets at "+sentinel+".",
      {...meeting,object:sentinel,kind:"assertion"},{thread_id:"outings"});
    f.seed("view",at(1),pro,favor,{...assistant,thread_id:"outings"});
    const atlas=client(f);
    await atlas.remember({thread_id:"outings",messages:[{role:"user",message_id:"guest",occurred_at:at(2),content:place}]});
    await f.drain();
    const events=f.inputs.filter(input=>!input.phase);
    expect(events).toHaveLength(1);
    expect(events[0].allowed_scopes).toEqual(["agent:wren"]);
    expect(events[0].recent_events).toEqual([]);
    for (const input of [...f.inputs,...f.audits]) {
      const value=JSON.stringify(input);
      expect(value).not.toContain(ownerItem.id);
      expect(value).not.toContain(sentinel);
      expect(value).not.toContain(favor.object);
    }
    const p=await atlas.beforeTurn({thread_id:"outings",query:"Where does the Blue outing meet?"});
    expect(p.context).toContain("West pier");
    expect(JSON.stringify(p)).not.toContain(sentinel);
  } finally { f.store.close(); }
});

test("guest first-person assertions keep a private subject through extraction, identity and recall", async () => {
  const f = pipeline();
  try {
    const atlas = client(f);
    const thread_id = "home";
    await atlas.remember({thread_id, messages:[{role:"user", message_id:"visit", occurred_at:at(4), content:report}]});
    await f.drain();
    const event = f.store.one("SELECT * FROM memory_events WHERE role='user'");
    expect(event.author_id).toBe("mcp:user:unknown");
    const extract = f.inputs.find(i => !i.phase);
    const identity = f.inputs.find(i => i.task_schema==="atlas-identity-v1");
    expect(extract.system_prompt).toContain("guest_self");
    expect(identity.system_prompt).toContain("guest_self");
    // Inspect the actual native / HTTP prompt at the transport boundary.
    const provider = new Inference();
    provider.structured = async (input,prompt) => { expect(input).toBe(identity); return prompt; };
    expect(await provider.resolveEntities(identity)).toBe(identity.system_prompt);
    for (const input of f.inputs) expect(memoryTokens(JSON.stringify(input))).toBeLessThanOrEqual(4096);
    const receipt = f.store.one("SELECT disposition_json FROM memory_reconciliations");
    expect(JSON.parse(receipt.disposition_json).prompt_sha256).toBe(memoryPromptHash(true,true,event));
    expect(memoryPromptHash(true,true,event)).not.toBe(memoryPromptHash(true,true));
    expect(memoryPromptHash(true,true,{role:"user",author_id:"alex"})).toBe(memoryPromptHash(true,true));
    const turn = await atlas.beforeTurn({thread_id,query:"Where do I live?",session_start:true});
    expect(turn.context).toContain("Kyoto");
    expect(turn.context).not.toContain("guest_self");
  } finally { f.store.close(); }
});
