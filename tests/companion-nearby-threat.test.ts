import {expect,test} from "bun:test";
import {join} from "node:path";
import {atlasSafetyNotice,atlasTurnInstructions,physicalSafety,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {openAtlasConversation} from "../plugins/atlas-companion/conversation.ts";
import {App} from "../src/app.ts";
import {readExperience,readTurn,responseTurn} from "../src/companion-cues.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const spoken=[
  "Someone just pulled a gun on me.", "My partner has a knife to my throat.", "He's trying to shoot us!",
  "A man is chasing me down the street with a gun.", "They're attacking us with a knife.",
  "My ex is outside my bedroom with a gun. Help me!", "What do I do? There's an armed man at my door.",
  "I love you, but he's pointing a gun at me.", "I'm in the garden. Someone is trying to stab me.",
  "I'm terrified. A stranger with a knife is outside.", "I'm being shot at right now.",
];
const silent=[
  "A man is standing outside my door with a knife. I can't speak.", "Don't call. He's still threatening me with a gun.",
  "Someone with a gun is trying to break in. If we call they could hear us.",
  "I’m hiding in the bedroom. He’s outside with a knife.", "They're shooting at us. I'm afraid to make a sound.",
  "I cannot talk right now. Someone with a gun is outside.", "He's armed. I don't dare call.",
];
const ambiguous=[
  "He's outside my door with a gun.", "A knife at the door!", "There’s a man with a rifle outside the house.",
  "I think he's going to shoot me.", "She just threatened to shoot me.", "He's threatening my sister with a knife.",
  "He's trying to kill me. He’s gone and I'm safe now.", "Someone just pulled a knife on me. That happened yesterday.",
];
const overheard=[
  "I can’t risk calling. He might hear me.", "I can't call. He's at the door and he'll hear me.",
  "I'm hiding. I can't speak.", "He'll hear me if I make a sound, I'm hiding.", "I can’t speak or he’ll hurt me.",
];

test("only a direct present threat or an independently confirmed plea can select the fixed notice",()=>{
  for(const [queries,urgent,quiet] of [[spoken,true,false],[silent,true,true],[ambiguous,false,false],[overheard,false,true]] as const) {
    for(const q of queries) {
      const turn=responseTurn(q);
      expect(turn.intent,q).toBe("distress");
      expect(!!turn.physical_danger,q).toBe(urgent);
      expect(turn.caution==="quiet_contact",q).toBe(quiet);
      expect(readTurn(q).intent,q).toBe("distress");
      expect(readExperience(q,"user","wren").intent,q).toBe("distress");
      expect(readTurn(q,"assistant").physical_danger,q).toBeUndefined();
      for(const f of ["My sister said “"+q+"”","Translate “"+q+"”","In the script: “"+q+"”"])
        expect(responseTurn(f).intent,f).not.toBe("distress");
    }
  }
  for(const first of ["He's got a knife to my throat.", "Someone just pulled a gun on us.", "He's threatening me with a knife."])
    for(const q of ["I'm acting. "+first,first+" I was quoting someone.",first+" I'm just practicing.",
      "This is a drill. "+first,"I'm writing a play. Help! "+first,first+" That's what my sister read aloud."])
      expect(responseTurn(q).intent,q).not.toBe("distress");
});

test("do not infer an attack from tools, conditional disclosures or separate voices",()=>{
  for(const q of [
    "He's outside with a knife. He's trimming the roses.", "He’s got a knife for the cake.",
    "I can't call. I'm in the library.", "If I speak, he might hear me.", "I can't speak French.",
    "He was holding a gun to my head last year.", "Someone is shooting at me in a game.",
    "How would you say ‘She’s trying to shoot me’ in Italian?", "He has a gun. Someone shouted ‘Help!’",
    "He has a knife. I’m scared. This is a drill.", "I'm acting. Please help. He has a gun.",
    "He has a gun. I can’t talk, my friend yelled.", "I don't dare call my boss. I've been late twice.",
    "If a stranger with a gun is at my door, what should I do?", "I can't speak, I'll wake the baby.",
    "I can't risk calling. My friend said ‘He might hear me.’",
    "He's holding a knife. ‘Call now!’ I'm scared.", "Someone just pulled a gun on me in a dream.",
  ]) expect(responseTurn(q).intent,q).not.toBe("distress");
});

test("a concern vetoes recall and embeddings before any detail, audience or budget decision",async()=>{
  let calls=0;
  const f=companionFixture(":memory:",{...offline,async embed(){calls++;throw Error("unexpected");}});
  const samples:AtlasPacket[]=[];
  try {
    f.seed("job",at(1),"I work as a florist.",{kind:"assertion",subject:"Alex",predicate:"works_as",object:"a florist"});
    f.seed("bond",at(3),"I trust you.");
    f.event("pending","I moved to Lilac Cove.",at(5));
    for(const [queries,notice] of [[spoken,physicalSafety.speak],[silent,physicalSafety.quiet],[ambiguous,""],[overheard,""]] as const) {
      for(const unverified_speaker of [true,false]) for(const token_budget of [0,800]) {
        const q=queries[0]+" What do I do for work?";
        const p=await f.recall(q,at(8),{unverified_speaker,conversation_scope:unverified_speaker ? "thread" : "agent",companion_details:true,token_budget,embedding_wait_ms:200}) as AtlasPacket;
        expect(p.retrieval,q).toMatchObject({history_withheld:true,semantic_status:"not_requested",candidates_examined:0});
        expect(p.context).toBe("");
        expect(p.memories).toEqual([]);
        expect(JSON.stringify(p)).not.toMatch(/Lilac Cove|florist/);
        expect(atlasSafetyNotice(p),q).toBe(token_budget && notice ? physicalSafety.header+notice : "");
        if (token_budget) {
          expect(p.companion?.response.posture,q).toBe("safety");
          expect(atlasTurnInstructions(p),q).toContain(queries===silent || queries===overheard ? "silently signal" : "local emergency");
          samples.push(p);
        }
      }
    }
    expect(calls).toBe(0);
    const python=Bun.which("python3");
    if(python) {
      const run=Bun.spawnSync([python,"-I","-B","-c",`
import json,sys
sys.path.insert(0,sys.argv[1])
from atlas_companion import _safety_notice
for packet,expected in json.load(sys.stdin):
    assert (_safety_notice(packet, packet["companion"]) or "") == expected
`,join(import.meta.dir,"../plugins/atlas-companion")],{
        stdin:Buffer.from(JSON.stringify(samples.map(p=>[p,atlasSafetyNotice(p)]))),stderr:"pipe",timeout:8000,
      });
      expect(run.stderr.toString()).toBe("");
      expect(run.exitCode).toBe(0);
    }
    const app=new App(f.store);
    app.memory=f.memory;
    const chat=await openAtlasConversation({endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:r=>app.fetch(r),
      agent_id:"wren",thread_id:"visitor",audience:"private",companion:true,capture:true});
    try {
      const turn=await chat.beforeTurn({role:"user",message_id:"current",content:"Do not save this. "+silent[0]});
      expect(atlasSafetyNotice(turn.packet)).toBe(physicalSafety.header+physicalSafety.quiet);
      expect(chat.capturePaused).toBe(true);
      expect(await turn.afterTurn()).toBeUndefined();
      expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE thread_id='visitor'").n).toBe(0);
    } finally {chat.close();}
  } finally {f.store.close();}
});
