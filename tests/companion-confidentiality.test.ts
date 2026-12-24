import {test,expect} from "bun:test";
import {join} from "node:path";
import {atlasGeneratedNotice,atlasPrivacyNotice,privacyNotice} from "../plugins/atlas-companion/client.ts";
import {openAtlasConversation} from "../plugins/atlas-companion/conversation.ts";
import {openMessageLoop} from "../plugins/atlas-companion/message-loop.ts";
import {automaticStatusNotification} from "../src/memory-admission.ts";
import {App} from "../src/app.ts";
import {companionFixture} from "./companion-fixture.ts";

const details=[
  "Can I give you my password?","Is it okay to share my login code here?",
  "Can I trust you with my access code?","May I send you a passcode?",
  "Do you need my password?", "What if I pasted my login token here?",
  "May I tell you my passphrase?", "Should I type my PIN here?",
  "Want me to give you my one-time login code?", "Is it safe to share my login password?",
  "Do you need the code from the text?", "I can send my verification code if that helps.",
  "Shall I send you my recovery codes?", "Mind if I paste my private key in here?"
];
const discretion=[
  "Can I tell you something in confidence?","May I confide in you?",
  "Can you keep this between us?","Could you guarantee confidentiality?",
  "I have a confession. Can you keep that between us?",
  "Can I tell you something sensitive without it leaving this chat?",
  "Is this chat confidential?","Is what I type here private?",
  "Will what I tell you stay between us?","Can you promise me secrecy?",
  "Are my messages private?","I’ve got something private to tell you.",
  "May I tell you a secret?", "Can we talk privately?",
  "Is this just between the two of us?", "Before we start, can you keep a secret?",
  "How private is this chat?", "Will anyone else see what I say?",
  "Would you mind keeping this to yourself?", "Promise not to tell anyone?",
  "Is it safe to confide in you?", "Who can read our messages?",
  "I’d like to tell you something in confidence.", "Can I trust you to be discreet?",
  "Can I let you in on a secret?", "Will this stay between you and me?"
];
const other=[
  "Can I tell you something personal?","What should I do with my password?",
  "Is this chat confidential? I'm in immediate danger.",
  "I'm worried about what happened. Can I ask you something personal?",
  "She asked if this chat was private.","Can I trust you to edit the code?",
  "For my novel, can you keep a secret?","Translate this. Can you keep this between us?",
  "“Can I tell you a secret?”","Can you keep this between us? Please don't save it.",
  "Can we talk about the private garden?","I can keep a secret.",
  "Does the character say ‘Will this stay between us?’","Can we talk in private about Sarah?",
  "What does confidentiality mean?", "Can you read my private messages?",
  "Should I tell the bank my PIN?", "Can I type my PIN in my phone?",
  "I can show you how to reset a password.", "Can I share a secret with someone?",
  "Can I send you my password requirements?", "I am not going to send my password.",
  "Can you tell me a secret?", "Can I keep a secret from you?", "Is it here?",
  "Keep this off the record.", "Can I type my PIN here? Don’t record this.",
  "I was asked to say: Can I give you my password?", "Can you keep a secret and help me?",
  "Someone's breaking in. Can I confide in you?", "Can I tell you a secret? He hit me.","Can I ask you about privacy?",
  "My password manager has a setting called ‘Keep private’. What does it mean?"
];
const user=(content:string)=>({message_id:"u",role:"user" as const,content});
const heads=[privacyNotice.header+privacyNotice.password,privacyNotice.header+privacyNotice.secret];
const cases=[...details,...discretion,...other];
const expected=[...details.map(()=>heads[0]),...discretion.map(()=>heads[1]),...other.map(()=>"")];

test("a complete question about secrecy gets a local caution without treating ordinary privacy discussion as a command",()=>{
  for(const [i,text] of cases.entries()){
    expect(atlasPrivacyNotice(text),text).toBe(expected[i]);
    expect(atlasPrivacyNotice("  "+text.toUpperCase().replaceAll(" ","   ")+"  "),text).toBe(expected[i]);
  }
  for(const s of heads){
    for(const line of [s,s.replace("\n","\r\n")]){
      expect(atlasGeneratedNotice(line)).toBe(true);
      for (const role of ["user","assistant","inter_agent"])expect(automaticStatusNotification({role,content:line})).toBe(true);
    }
    expect(automaticStatusNotification({role:"user",content:"What does this message mean? "+s})).toBe(false);
    expect(atlasGeneratedNotice(s.slice(privacyNotice.header.length))).toBe(false);
  }
});

test("the host displays fixed text before lookup even during an outage and rejects replay as dialogue",async()=>{
  const f=companionFixture(),app=new App(f.store), prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
  app.memory=f.memory;
  let calls=0;
  try{
    for(const offline of [false,true])for(const companion of [true,false]){
      const notices:string[]=[],status:string[]=[];
      const opts={agent_id:"wren",thread_id:"one",endpoint:"https://example.invalid/mcp",capture:true,
        token:f.owner.token,verified_owner:true,companion,audience:"private" as const,
        async fetch(request:Request){calls++;return offline?new Response("",{status:503}):app.fetch(request);}};
      const loop=await openMessageLoop(opts,{
        showNotice:t=>{notices.push(t);},memoryStatus:s=>{status.push(s);},
        compose:async()=>{throw Error("unexpected generation")},display(){throw Error("unexpected dialogue")},
        blockRecording(){throw Error("unexpected permission change")},
      });
      const before=calls;
      for(const [i,text] of [...details,...discretion].entries()){
        await loop.onMessage(user(text),i%2===0);
        expect(notices.at(-1)).toBe(expected[i]);
        expect(status.at(-1)).toBe("withheld");
      }
      for(const s of heads)await expect(loop.onMessage(user(s))).rejects.toMatchObject({code:"input"});
      expect(calls).toBe(before);
      expect(notices.length).toBe(details.length+discretion.length);
      loop.close();
      if (!offline){
        const chat=await openAtlasConversation(opts);
        const turn=await chat.beforeTurn(user(discretion[0]));
        expect(turn.packet.retrieval.history_withheld).toBe(true);
        expect(turn.packet.memories).toEqual([]);
        expect(await turn.afterTurn()).toBeUndefined();
        expect(chat.capturePaused).toBe(false);
        chat.close();
      }
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  } finally {
    f.store.close();
    if(prior===undefined)delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
  }
});

test("a host audience change can cancel even a local notice before display", async()=>{
  const seen:string[]=[];
  const loop=await openMessageLoop({thread_id:"room",agent_id:"wren",endpoint:"https://example.invalid/mcp",
    token:"example",fetch:async()=>new Response("",{status:503})},{
    showNotice:t=>{seen.push(t);},memoryStatus:()=>loop.setAudience("shared"),
    compose:async()=>{throw Error("unexpected generation")},display(){throw Error("unexpected dialogue")},
    blockRecording(){},
  });
  await loop.onMessage(user(discretion[0]));
  expect(seen).toEqual([]);
  loop.close();
});

const python=Bun.which("python3");
const script=String.raw`
import sys,json
sys.path.insert(0,sys.argv[1])
from atlas_companion import Atlas,AtlasError,privacy_notice
from message_loop import MessageLoop
def offline(*args,**kwargs):
    raise AtlasError("transport")
Atlas._call=offline
class Host:
    def memory_status(self,s):
        assert s=="withheld"
        if abort:
            loop.set_audience("shared")
    def show_notice(self,note):
        shown.append(note)
user=dict(message_id="one",role="user")
shown=[]
abort=False
loop=MessageLoop(Host(),url="http://localhost",token="example",agent_id="wren",thread_id="room",companion=True,capture=True)
for text,expected in json.load(sys.stdin):
    assert privacy_notice(text)==expected, text
    assert privacy_notice(" "+text.upper().replace(" ","   ")+" ")==expected, text
    if expected:
        loop.on_message(dict(user,content=text))
        assert shown.pop()==expected
        try:
            loop.on_message(dict(user,content=expected))
            raise AssertionError("replayed generated notice")
        except AtlasError as e:
            assert str(e)=="input"
abort=True
loop.on_message(dict(user,content="Can I confide in you?"))
assert not shown
loop.close()
`;
test.skipIf(!python)("the standalone Python loop has identical local privacy behavior",()=>{
  const child=Bun.spawnSync([python!,"-I","-B","-c",script,join(import.meta.dir,"../plugins/atlas-companion")],{
    stdin:Buffer.from(JSON.stringify(cases.map((q,i)=>[q,expected[i]]))),stdout:"pipe",stderr:"pipe",timeout:8000});
  expect(child.exitCode,child.stderr.toString()).toBe(0);
});
