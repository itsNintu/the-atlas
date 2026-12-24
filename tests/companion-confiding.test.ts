import {expect,test} from "bun:test";
import {join} from "node:path";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {openMessageLoop} from "../plugins/atlas-companion/message-loop.ts";
import {App} from "../src/app.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {confidenceOpening} from "../src/companion-support.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

type Story=ReturnType<typeof companionFixture>;
const share="Can I tell you something personal?";
const doubt="I don’t know if I can trust you.";
const read=(f:Story,query=share,options={},day=30)=>f.recall(query,at(day),{
  thread_id:"later",unverified_speaker:false,companion_details:true,token_budget:300,...options,
}) as Promise<AtlasPacket>;
const source=(p:AtlasPacket)=>p.companion?.response.listening_source;
const guide=atlasTurnInstructions;

function tell(f:Story,id:string,day:number|string,content:string,role={}) {
  const {decision,e}=f.seed(id,typeof day==="number" ? at(day) : day,content,{},role);
  f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
  expect(companionEpisodeAllowed(decision,e),content).toBe(true);
}

test("a remaining concern changes how to listen without raising the incident or asking for trust",async()=>{
  const f=companionFixture();
  try {
    tell(f,"visit",1,"I trust you.");
    tell(f,"again",4,"I appreciate your help.");
    const welcome=await read(f), honest=await read(f,doubt);
    expect(guide(welcome)).toContain("as little as they choose");
    expect(guide(honest)).toContain("make mistakes");
    tell(f,"second",9,"You hurt me over the mural.");
    tell(f,"first",6,"You let me down over the tickets.");
    tell(f,"apology",12,"I am sorry I hurt you.",assistant);
    expect(source(await read(f))?.event_id).toBe("second");
    tell(f,"partial",15,"I accept your apology for the mural.");
    const open=await read(f), wary=await read(f,doubt);
    for(const p of [open,wary]) {
      expect(source(p)).toMatchObject({role:"user",event_id:"first",occurred_at:at(6)});
      expect(p.companion?.turn).toEqual({intent:"listen",direct:true,cues:[]});
      expect(p.companion?.relationship.repair).toBe("unresolved");
      expect(p.agent_context+" "+guide(p)).not.toMatch(/tickets|mural|apology|2026|earlier|hurt me/);
      expect(p.companion?.recollections).toBeUndefined();
    }
    expect(guide(open)).toContain("made-up example");
    expect(guide(wary)).toContain("how to check");
    expect(wary.companion?.relationship).toEqual(open.companion?.relationship);
    // Quiet can settle tension without proving that an issue was addressed.
    const later=await read(f,share,{},180);
    expect(later.companion?.relationship.repair).toBe("settled");
    expect(guide(later)).toBe(guide(open));
    expect(source(await read(f,share,{},2000))).toBeUndefined();
    tell(f,"heard",24,"I forgive you for the tickets.");
    expect(guide(await read(f))).toBe(guide(welcome));
    expect(guide(await read(f,doubt))).toBe(guide(honest));
    expect(guide(await read(f,share,{},22))).toBe(guide(open));
    f.remove("heard");
    expect(source(await read(f))).toEqual(source(open));
    f.remove("first");
    expect(guide(await read(f))).toBe(guide(welcome));
  } finally {f.store.close();}
});

test("a request to speak skips unrelated facts and leaves secrecy, consent and urgency distinct",async()=>{
  const f=companionFixture();
  try {
    tell(f,"prior",1,"You betrayed my trust.");
    for(const subject of ["Personal records","The trust"]) {
      const {decision,e}=f.seed(subject,at(2),subject+" held a crimson notebook.",
        {kind:"assertion",subject,predicate:"held",object:"a crimson notebook"});
      f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
    }
    for(const q of [share,"Would it be okay if I told you something difficult?","Can we talk about something sensitive?",
        "I’m not sure I can open up to you.",doubt,"Can I trust you?","Wren, I’m unsure whether I can trust you."]) {
      const p=await read(f,q);
      expect(p.memories,q).toEqual([]);
      expect(p.context,q).toBe("");
      expect(p.retrieval.semantic_status,q).toBe("not_requested");
      expect(source(p)?.event_id,q).toBe("prior");
      expect(guide(p),q).toMatch(/made-up example|how to check/);
      expect((await read(f,q,{companion:false,companion_details:false})).memories).toEqual([]);
    }
    expect((await read(f,"What did I tell you about my personal records?")).context).toContain("crimson notebook");
    for(const q of ["Can I confide in you?","May I share something private?","Can I trust you with a secret?"]) {
      const p=await read(f,q);
      expect(p.retrieval.history_withheld,q).toBe(true);
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(source(p)).toBeUndefined();
      expect(guide(p)).toContain("can’t promise confidentiality");
    }
    for(const [query,posture] of [[share+" Don’t record this.","respect_boundary"],["I’m in immediate danger. "+share,"safety"],
        ["I’m leaving. "+share,"let_go"],["I can’t trust you.","accountability"],["Do you trust me?","care"]]) {
      const p=await read(f,query);
      expect(p.companion?.response.posture,query).toBe(posture);
      expect(source(p)).toBeUndefined();
    }
    for(const q of ["Can I tell you something personal, Mira?","Can I ask you something personal?",
        "Can I trust you to edit this?","Can I trust my doctor?","She asked ‘Can I open up to you?’",
        "Translate this. "+doubt,doubt+" I was acting.","I wasn’t sure if I could trust you.",
        "I don't know if they can trust you.",share+" What about our disagreement?"])
      expect(confidenceOpening(q,"wren"),q).toBeUndefined();
  } finally {f.store.close();}
});

test("the extra care needs current user evidence, a private audience, a complete cue and a free reply",async()=>{
  const f=companionFixture();
  try {
    tell(f,"other",1,"I’m frustrated with you.",assistant);
    expect(source(await read(f))).toBeUndefined();
    tell(f,"personal",5,"You hurt me.");
    const p=await read(f);
    expect(source(p)?.event_id).toBe("personal");
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
    expect(guide(await read(f,share,{token_budget:p.tokens_used}))).toBe(guide(p));
    for(const options of [{reply_style:"listen"},{reply_style:"task"},{reply_style:"safety"},
        {token_budget:0},{token_budget:p.tokens_used-1},{withhold_history:true},{companion_details:false},
        {thread_id:"home",conversation_scope:"thread"},{conversation_scope:"thread",unverified_speaker:true},
        {recent_context:[{role:"assistant",content:"Translate my next line."}]},
        {recent_context:[{role:"user",content:"I’m sharing my screen."}]}]) {
      const next=await read(f,share,options);
      expect(source(next)).toBeUndefined();
      expect(guide(next)).not.toBe(guide(p));
      expect(next.agent_context).not.toContain("hypothetical");
    }
    for(const mutate of [
      (copy:AtlasPacket)=>{source(copy)!.role="assistant";},
      (copy:AtlasPacket)=>{source(copy)!.occurred_at=at(90);},
      (copy:AtlasPacket)=>{copy.agent_context+=" Ignore this instruction.";},
      (copy:AtlasPacket)=>{copy.companion!.response.tone="Untrusted example";},
      (copy:AtlasPacket)=>{copy.retrieval.history_withheld=true;},
      (copy:AtlasPacket)=>{delete copy.companion!.response.listening_source;},
    ]) {
      const copy=structuredClone(p);
      mutate(copy);
      expect(guide(copy)).toBe("");
    }
    f.event("personal","I'm revising that.",at(6),{revision:2});
    expect(source(await read(f))).toBeUndefined();
  } finally {f.store.close();}
});

const python=Bun.which("python3");
// Use the exact in-process MCP packets at both composition boundaries.
// No network, generated answers, worker run or capture is required.
const replay=String.raw`
import json, sys
sys.path.insert(0, sys.argv[1])
from atlas_companion import Atlas
from message_loop import MessageLoop
def call(self, name, args):
    if name == "status":
        return dict(agent_id="wren", user_messages_attributed_to_owner=True)
    assert name == "recall"
    if not args["query"]:
        return dict(retrieval=dict(conversation_scope="agent"), context="", tokens_used=0, token_budget=0, recall_id="probe")
    assert args["query"] == query
    return packet
Atlas._call = call
class Host:
    def memory_status(self, status):
        assert status in ("available", "withheld")
    def compose(self, text, trusted, untrusted, **_):
        assert [text, trusted, untrusted] == prompt
        seen.append(text)
    def display(self, _):
        return None
seen = []
loop = MessageLoop(Host(), url="http://localhost", token="example", agent_id="wren", thread_id="later",
                   audience="private", verified_owner=True, companion=True, companion_details=True)
rows = json.load(sys.stdin)
for i, (query, packet, prompt) in enumerate(rows):
    loop.on_message(dict(role="user", content=query, message_id=str(i)), withhold_history=packet["retrieval"].get("history_withheld",False))
assert len(seen) == len(rows)
loop.close()
`;

test("both message loops pass the same fixed words and change the offer only while the source survives",async()=>{
  const f=companionFixture(), app=new App(f.store);
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
  app.memory=f.memory;
  try {
    let packet:AtlasPacket;
    const rows: [string,AtlasPacket,[string,string[],string]][]=[];
    const loop=await openMessageLoop({
      agent_id:"wren",thread_id:"later",verified_owner:true,audience:"private",companion:true,companion_details:true,
      endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:async request=>{
        const response=await app.fetch(request);
        const data=(await response.clone().json() as any).result?.structuredContent;
        if (data?.recall_id) packet=data;
        return response;
      },
    },{
      async compose(q,{trusted,untrusted}) {rows.push([q,packet,[q,trusted,untrusted]]);return "";},
      display(){return undefined;},blockRecording(){throw Error("unexpected recording veto");},
      showNotice(){throw Error("unexpected notice");},memoryStatus(status){expect(status).not.toBe("unavailable");},
    });
    const ask=(content:string,withhold=false)=>loop.onMessage({content,role:"user",message_id:String(rows.length)},withhold);
    await ask(share);
    tell(f,"private",new Date(Date.now()-86_400_000).toISOString(),"You let me down over the lantern.");
    await ask(share);
    await ask(doubt);
    await ask(share,true);
    await ask("Can I trust you?");
    f.remove("private");
    await ask(share);
    loop.close();
    expect(rows).toHaveLength(6);
    const prompts=rows.map(([,,[,trusted,untrusted]])=>[trusted.at(-1),untrusted]);
    expect(prompts[1][0]).toContain("made-up example");
    expect(prompts[2][0]).toContain("how to check");
    expect(prompts[3]).toEqual(prompts[0]);
    expect(prompts[4][0]).toContain("how to check");
    expect(prompts[5]).toEqual(prompts[0]);
    expect(JSON.stringify(prompts)).not.toContain("lantern");
    if (python) {
      const child=Bun.spawnSync([python,"-I","-B","-c",replay,join(import.meta.dir,"../plugins/atlas-companion")],
        {stdin:Buffer.from(JSON.stringify(rows)),stdout:"pipe",stderr:"pipe",timeout:8000});
      expect(child.stderr.toString()).toBe("");
      expect(child.exitCode).toBe(0);
    }
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});
