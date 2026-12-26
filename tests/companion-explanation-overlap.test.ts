import {expect,test} from "bun:test";
import {join} from "node:path";
import {App} from "../src/app.ts";
import {atlasCompanion,atlasTurnInstructions} from "../plugins/atlas-companion/client.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",object:"an earlier request",scope:"business:alex"};
const omitted={...offline,async curate(){return {decisions:[]}}};

async function withdraw(f:ReturnType<typeof companionFixture>,route:string,id:string,when:number,condition:string) {
  const text="I withdraw my request for plain words when "+condition+".";
  if (route==="omitted") {
    f.event(id,text,at(when));
    expect(await f.worker.runOnce()).toBeTrue();
  } else f.seed(id,at(when),text,route==="episode"?episode:shared);
}

const learning="I’m having trouble understanding the concept of buoyancy. ";
const question="Can you explain the contrast setting on my printer?";
test("an explanation can refer back to one named concept in the current request",async()=>{
  const f=companionFixture();
  try {
    const request="Whenever you explain buoyancy, please use plain words.";
    const rule=parseSupport(request,"wren");
    f.seed("named",at(1),request,episode);
    const read=async(query:string)=>(await f.state(query,at(9),owner)).response.preference?.source.event_id;
    for(const query of [learning+"Can you explain it?",learning+"Could you help me understand it?",
        "This is a difficult concept of buoyancy. Can you walk me through it?"]) {
      expect(await read(query),query).toBe("named");
      expect(currentSupportConditions(query,"wren")?.map(supportScope),query).toContain(supportScope(rule!));
    }
    for(const query of [learning+"Could you explain drag?",learning+"Can you critique the title?",
        "I know about buoyancy. Can you explain it?", "My sister is struggling to understand the concept of buoyancy. Can you explain it?",
        "I read the book about buoyancy. Please explain it.",learning+"Could you explain it in technical terms?"])
      expect(await read(query),query).toBeUndefined();
  } finally {f.store.close()}
});

// Different subjects can overlap on one actual question. They do not
// impose an order on two active requests, but ending a response on one
// subject must stop that same response through the other in that case.
for(const [original,retired,current,other] of [
  ["you explain difficult concepts","you explain buoyancy","Explain the tricky concept of buoyancy.","Explain the tricky concept of drag."],
  ["you explain difficult concepts","you explain buoyancy","Could you unpack the tricky concept about buoyancy?","Could you unpack this tricky idea?"],
  ["you explain things","you explain buoyancy",learning+"Can you explain it?",learning.replace("buoyancy","drag")+"Can you explain it?"],
  ["you explain things","you explain buoyancy",learning+"Can you explain it in depth?",learning.replace("buoyancy","drag")+"Can you explain it in depth?"],
  ["I have trouble understanding new ideas","you explain buoyancy",learning+"Could you unpack it?",learning.replace("buoyancy","drag")+"Could you unpack it?"],
  ["you explain buoyancy","I have trouble understanding new ideas",learning+"Could you explain it?","Could you explain buoyancy?"],
  ["you explain a printer","you explain contrast settings",question,"What does the density setting on my printer mean?"],
  ["you explain printer settings","you explain contrast settings",question,"What does the density setting on my printer mean?"],
  ["you explain contrast settings","you explain printer settings",question,"Could you explain the contrast setting on my monitor?"],
  ["you explain printer settings","you explain printer contrast settings",question,"What does the density setting on my printer mean?"],
  ["you explain things","I ask how to repair my amplifier","How do I fix my amplifier in depth?","How do I fix my speaker in depth?"],
  ["you explain things","you explain printer settings",question.replace("?"," in depth?"),question.replace("printer","monitor")],
]) for(const route of ["episode","omitted"]) {
  test("refusal via "+route+" applies on the same question — "+original+" / "+retired+" — "+current,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(query:string)=>(await f.state(query,at(9),owner)).response.preference?.source.event_id;
      f.seed("original",at(1),"Whenever "+original+", use plain words.",episode);
      expect(await read(current),current).toBe("original");
      expect(await read(other),other).toBe("original");
      await withdraw(f,route,"stop",2,retired);
      expect(await read(current),current).toBeUndefined();
      expect(await read(other),other).toBe("original");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read(current),current).toBeUndefined();
      expect(await read(other),other).toBe("original");
      f.seed("renew",at(3),"Whenever "+retired+", use plain words.",episode);
      expect(await read(current),current).toBe("renew");
      f.remove("renew");
      expect(await read(current),current).toBeUndefined();
      f.remove("stop");
      expect(await read(current)).toBe("original");
    } finally {f.store.close()}
  });
}

for (const route of ["episode","omitted"]) test("a renewed request respects another refusal via "+route,async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(text:string)=>(await f.state(text,at(9),owner)).response.preference?.source.event_id;
    const monitor=question.replace("printer","monitor");
    f.seed("device",at(1),"Whenever you explain printer settings, use plain words.",episode);
    f.seed("setting",at(2),"Whenever you explain contrast settings, keep it brief.",episode);
    expect(await read(question)).toBeUndefined();
    expect(await read(monitor)).toBe("setting");
    await withdraw(f,route,"first",3,"you explain contrast settings");
    expect(await read(question)).toBe("setting");
    f.seed("renew",at(4),"From now on, whenever you explain contrast settings, use plain words.",episode);
    expect(await read(question)).toBe("renew");
    await withdraw(f,route,"second",5,"you explain printer settings");
    expect(await read(question)).toBeUndefined();
    expect(await read(monitor)).toBe("renew");
    f.remove("second");
    expect(await read(question)).toBe("renew");
  } finally {f.store.close()}
});

test("technical wording and depth apply to different response preferences, separately or together",()=>{
  for(const [when,ask] of [
    ["you explain buoyancy",learning+"Could you explain it"],
    ["I have trouble understanding new ideas",learning+"Can you walk me through it"],
    ["you explain printer settings",question.slice(0,-1)],
    ["I ask how to fix my amplifier","How can I fix my amplifier"],
  ]) {
    const plain=parseSupport("Whenever "+when+", use plain words.","wren")!;
    const brief=parseSupport("Whenever "+when+", please keep it brief.","wren")!;
    for(const [suffix,wantPlain,wantBrief] of [
      [" in detail?",true,false],
      [" in technical terms?",false,true],
      [" in depth using technical language?",false,false],
      [" in technical terms in depth?",false,false],
      [" in detail, with technical terms, please?",false,false],
    ] as const) {
      const query=ask+suffix,turn=responseTurn(query);
      expect(supportMatch(plain,query,turn,[],"wren")>0,query).toBe(wantPlain);
      expect(supportMatch(brief,query,turn,[],"wren")>0,query).toBe(wantBrief);
      expect(currentSupportConditions(query,"wren")?.map(supportScope),query).toContain(supportScope(plain));
    }
  }
});

for (const route of ["episode","shared","omitted"]) {
  test("each overlapping request needs its own renewal after independent withdrawals via "+route,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const device="Whenever you explain printer settings, use plain words.";
      const setting="Whenever you explain contrast settings, use plain words.";
      const read=async()=>(await f.state(question,at(9),owner)).response.preference?.source.event_id;
      f.seed("device",at(1),device,episode);
      await withdraw(f,route,"stop-setting",2,"you explain contrast settings");
      f.seed("renew-setting",at(3),setting,episode);
      expect(await read()).toBe("renew-setting");
      f.seed("repeat-device",at(4),device,episode);
      expect(await read()).toBe("repeat-device");
      await withdraw(f,route,"stop-device",5,"you explain printer settings");
      expect(await read()).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      f.seed("renew-device",at(6),device,episode);
      expect(await read()).toBe("renew-device");
      f.remove("renew-device");
      expect(await read()).toBeUndefined();
      f.remove("stop-device");
      expect(await read()).toBe("repeat-device");
      f.remove("renew-setting");
      expect(await read()).toBeUndefined();
      f.remove("stop-setting");
      expect(await read()).toBe("repeat-device");
    } finally {f.store.close()}
  });
}

test("a tied renewal or unresolved disagreement cannot clear a retained refusal",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async()=>(await f.state(question,at(9),owner)).response.preference?.source.event_id;
    const request="Whenever you explain contrast settings, use plain words.";
    f.seed("device",at(1),"Whenever you explain printer settings, use plain words.",episode);
    await withdraw(f,"omitted","stop",2,"you explain contrast settings");
    f.seed("tie",at(2),request,episode);
    expect(await read()).toBeUndefined();
    f.seed("renew",at(3),request,episode);
    expect(await read()).toBe("renew");
    f.seed("conflict",at(4),"Whenever you explain contrast settings, keep it brief.",episode);
    expect(await read()).toBeUndefined();
    f.remove("conflict");
    expect(await read()).toBe("renew");
  } finally {f.store.close()}
});

const python=Bun.which("python3");
const verifyHost=String.raw`
import json, sys
sys.path.insert(0, sys.argv[1])
from atlas_companion import Atlas
data = json.load(sys.stdin)
class Reader(Atlas):
    def _call(self, name, args):
        packet = super()._call(name, args)
        if name == "recall":
            self.response = packet.get("companion", {}).get("response")
        return packet
host = Reader(url=data["url"], token=data["token"], thread_id="home", agent_id="wren",
              verified_owner=True, companion=True, companion_details=True)
reply = host.before_turn(data["query"], token_budget=220)
assert host.response == data["response"]
assert reply.agent_context == data["context"] and reply.tokens_used == data["tokens"]
assert reply.turn_instructions == data["instructions"] and reply.conversation_scope == "agent"
hidden = host.before_turn(data["query"], withhold_history=True)
assert hidden.history_withheld and not hidden.agent_context
`;

test("both host clients agree on a renewed explanation, its citation and withdrawal",async()=>{
  const f=companionFixture(":memory:",omitted),app=new App(f.store);
  app.memory=f.memory;
  const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch:req=>app.fetch(req)});
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const host=atlasCompanion({endpoint:server.url.origin+"/mcp",token:f.owner.token,companion:true,
      companion_details:true,embedding_wait_ms:0});
    const turn={query:learning+"Can you explain it?",thread_id:"home",token_budget:220};
    const read=async(id?:string)=>{
      const packet=await host.beforeTurn(turn),instructions=atlasTurnInstructions(packet);
      expect(packet.companion?.response.preference?.source.event_id).toBe(id);
      expect(instructions.includes("plain words")).toBe(!!id);
      expect(JSON.stringify(packet)).not.toMatch(/overlaps|difficulty:learning|withdrawal_key|I withdraw my request/);
      expect((await host.beforeTurn({...turn,withhold_history:true})).agent_context).toBe("");
      if (!python) return;
      const data={url:server.url.origin,token:f.owner.token,query:turn.query,response:packet.companion?.response,
        context:packet.agent_context,tokens:packet.tokens_used,instructions};
      const child=Bun.spawn([python,"-I","-B","-c",verifyHost,join(import.meta.dir,"../plugins/atlas-companion")],
        {stdin:Buffer.from(JSON.stringify(data)),stdout:"ignore",stderr:"pipe",timeout:6000});
      const error=await new Response(child.stderr).text();
      expect(error.includes(f.owner.token)).toBeFalse();
      expect(error).toBe("");
      expect(await child.exited).toBe(0);
    };
    f.seed("learning",at(1),"When I have trouble understanding new ideas, use plain words.",episode);
    await withdraw(f,"omitted","stop",2,"you explain buoyancy");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    await read();
    f.seed("renew",at(3),"Whenever you explain buoyancy, use everyday words.",episode);
    await read("renew");
    f.remove("renew");
    await read();
    f.remove("stop");
    await read("learning");
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    await server.stop(true);
    f.store.close();
  }
},15_000);
