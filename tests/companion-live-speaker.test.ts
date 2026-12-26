import {expect,test} from "bun:test";
import {join} from "node:path";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {personalRestriction} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const fact="Where do I live?",story="How did I assemble the puppet stage?";
const handoffs=[
  "It's Cam typing now.", "This is Maël speaking.", "Hi, Jo here, I've taken over for a minute.",
  "My sister's typing for me now.", "My friend Ola is taking over the chat.",
  "Ana is asking the next question.", "My cousin will ask you the next question.",
  "I'm letting Ren type the next message.", "You're talking to Mara now.",
  "I'm handing her the keyboard now.", "I’ve just passed the phone to Kay.",
  "I handed my niece the tablet.", "The next message is from my daughter.",
  "The previous question came from me. The next one comes from my aunt.",
  "The next question comes from my little brother.",
  "Someone else is typing.", "I'm now the owner's friend.", "I've just taken over the chat.",
  "I'm talking instead of the account owner.", "I’m the account owner's son.",
  "I'm not the person you usually talk to.", "I just passed this conversation to Mara.",
  "This is his best friend here for a bit.", "It's their cousin now.",
  "My uncle is doing the typing for me.", "This is Jon taking over the keyboard.",
  "My friend is typing this on her own computer.", "My sister's typing this message on her own phone.",
  "Sara has the keyboard now.", "My friend is making this request on my behalf.",
  "Hey, her son here.", "I'm the owner's roommate.", "The keyboard is in Ren’s hands now.",
  "My daughter is using the chat today.", "My cousin’s using our conversation for a minute.",
  "My colleague Jo is currently using this thread.", "They’re on this chat right now.",
  "My son is on this chat now.", "Another person is using this session.", "Ren is using this chat.",
  "She is using my login today.", "My wife is still using this account.",
  "A friend is speaking now.", "My friend's now speaking.", "My brother is speaking to you now.",
  "My colleague is currently typing.", "My flatmate is typing right now.", "My niece is speaking instead of me.",
];
const listeners=[
  "I have my wife with me here.", "I'm seated beside my aunt.", "My partner is right here with me.",
  "My cousin's here next to me.", "My son is listening right now.", "My nephew is seated next to me.",
  "I'm not sure whether my aunt can hear this.",
  "My brother is in here too.", "My dad's right here.", "My roommate may still be sitting beside me.",
  "My colleague's looking through the chat.",
  "Kit's listening in.", "My aunt is in the room with me.", "Drew is sitting right next to me.",
  "My neighbour's looking through the replies.", "Dani is listening over my shoulder.",
  "My partner’s sitting beside me now.", "I just invited Rosa to read along.",
  "Kai is next to me.", "Maël’s beside me now.", "Dani is still here with me.",
  "Heads up, Amy-Lou is right beside me.", "She is next to me.",
  "My husband is in the room.", "My neighbour's in this room too.",
  "My mother’s still right next to me.", "My friend is also in the room.",
];
const quiet="I'm alone again.";
const user=(content:string)=>({role:"user" as const,content});
const reply={role:"assistant" as const,content:"All right."};

test("only the audience can clear when the user reports being alone",()=>{
  for (const line of [...handoffs,...listeners]) {
    expect(personalRestriction(line+" "+fact),line).toBe("public");
    expect(personalRestriction(fact,line),line).toBeTruthy();
    expect(personalRestriction(fact,"One second.",[line,"One second."]),line).toBe("public");
    expect(personalRestriction(fact,quiet,[line,quiet]),line).toBe(handoffs.includes(line)?"public":undefined);
    expect(personalRestriction(fact,"The call ended.",[line,"The call ended."]),line).toBe("public");
  }
  expect(personalRestriction(fact,"The script reads, Lara is typing now. Her brother is typing for me.")).toBe("public");
  expect(personalRestriction(fact,"The script reads, hello, but someone else is typing.")).toBe("public");
  expect(personalRestriction(fact,"The script reads, my daughter is using the chat today. Jo is on this chat now.")).toBe("public");
  expect(personalRestriction(fact,"The script reads, my daughter is using the chat today, but my aunt is here with me.")).toBe("public");
  expect(personalRestriction(fact,"My friend is typing on her own computer and she can see my screen.")).toBe("public");
  const call="I'm on a conference call.",ended="The call ended.";
  expect(personalRestriction(fact,call)).toBe("public");
  expect(personalRestriction(fact,ended,[call,ended])).toBeUndefined();
  expect(personalRestriction(fact,ended,[call+" My sister is sitting beside me.",ended])).toBe("public");
  expect(personalRestriction(fact,"I stopped sharing my screen.",[
    "I'm sharing my screen and Kit is listening in.","I stopped sharing my screen.",
  ])).toBe("public");
  expect(personalRestriction(fact,ended,[
    "I'm on a conference call and my neighbour's looking through the replies.",ended,
  ])).toBe("public");
  expect(personalRestriction("Luis is typing now: where do I live?")).toBe("public");
  expect(personalRestriction(fact,"I just handed her the keyboard. I'm the owner again.")).toBe("public");
  expect(personalRestriction(fact,"If I need help, my wife will ask the next question. Kit is listening in.")).toBe("public");
});

test("a private room, a private display and the end of a call each close only the named access",()=>{
  const room="My room is private.",display="The screen is now private.",call="The call ended.";
  const roomNotice="My partner is reading along.",sharing="I’m sharing my screen.",talk="I'm on a conference call.";
  const warnings=[
    [roomNotice,room], ["My brother is sitting beside me.",room],
    ["I'm using a shared screen.",display], [sharing,display], ["My display is visible to the team.",display],
    [talk,call], ["I'm on a conference call and the callers can hear you.",call],
    ["You're on speakerphone and everyone can hear this.", "I'm off speakerphone now."],
    ["We're live on air.", "The broadcast is over."],
  ];
  const after=(warning:string,end:string)=>personalRestriction(fact,end,[warning,end]);
  for (const [warning,end] of warnings) {
    expect(after(warning,end),warning).toBeUndefined();
    for (const other of [room,display,call]) {
      if(other===end) continue;
      expect(after(warning,other),warning+other).toBe("public");
      expect(personalRestriction(other+" "+fact,warning),warning+other).toBe("public");
    }
  }
  for(const second of ["my partner is reading along","my niece is reading this chat with me","my aunt can see this chat"]) {
    const pair="I'm on a conference call and "+second+".";
    expect(after(pair,call)).toBe("public");
    expect(after(pair,room)).toBe("public");
    expect(after(pair,call+" "+room)).toBeUndefined();
  }
  const both="The room is private and the display is private.";
  expect(after("I’m sharing my screen and Anna is next to me.",display)).toBe("public");
  expect(after("My sister is in the room and I’m on a conference call.",call)).toBe("public");
  expect(after(roomNotice+" "+sharing,both)).toBeUndefined();
  expect(after(roomNotice+" "+sharing+" "+talk,both)).toBe("public");
  for(const qualification of ["I think.","At least I hope so.","I guess?"]) {
    expect(after(sharing,display+" "+qualification)).toBe("public");
    expect(after(talk,call+" "+qualification)).toBe("public");
  }
  expect(after(sharing,display+" I think we need to buy paint.")).toBeUndefined();
  expect(after(sharing,display+" Just kidding.")).toBe("public");
  expect(after(sharing,"I wish the screen was private.")).toBe("public");
});

test("doubt about a live broadcast keeps that channel open",()=>{
  for (const warning of [
    "I don't know if the stream has ended.", "I'm not sure whether our broadcast is over.",
    "I'm not certain if we’re still live.", "I don’t know whether the livestream ended.",
  ]) {
    expect(personalRestriction(warning+" "+fact),warning).toBe("public");
    expect(personalRestriction(fact,warning),warning).toBe("public");
    for (const other of ["The room is private.", "My screen is private.", "The call ended."])
      expect(personalRestriction(fact,other,[warning,other]),warning).toBe("public");
    const stop="The broadcast has ended.";
    expect(personalRestriction(fact,stop,[warning,stop]),warning).toBeUndefined();
    expect(personalRestriction(fact,stop,["My aunt is here with me and "+warning,stop]),warning).toBe("public");
  }
});

test("a device, a quoted or proposed line and typing on another device are ordinary",()=>{
  for (const line of [
    "The last gift was from me. The next one is from my aunt.", "The next one comes from my uncle.",
    "The previous message was from me. The next one is for my uncle.",
    "I just gave my daughter a tablet for her birthday.", "My brother passed me a sandwich.",
    "Her sister is in her room.", "My brother's in the other room.", "My friend is in the room next door.",
    "Jo is next to me in this photo.", "My printer is next to me.", "Headphones are beside me.",
    "My laptop is still here with me.", "It is right next to me.", "I have bread here with me.",
    "I’m cooking and rice is beside me.", "I’ve got Wi-Fi here with me.", "My watch is next to me.",
    "I wrote ‘Tea is next to me.’ Now tea is next to me.", "iPhone is here with me.",
    "My brother said, Kai is beside me.", "If Lou is next to me, we can share an umbrella.",
    "I don't know if her stream has ended.", "The script reads, I don't know if the stream has ended.",
    "She wrote ‘I'm not sure whether our broadcast is over.’", "I don't know if the stream ended last night.",
    "I’m his sister.", "My roommate is sitting by my aunt.", "I have my headphones with me here.",
    "I'm sitting beside the keyboard.", "My printer is beside me.", "I have Spotify here with me.",
    "My phone's right here.", "My wife is in her room.", "My partner may be seated beside me tomorrow.",
    "I just took over the shift.", "The next question is about my sister.",
    "I'm not sure whether I can hear this.", "I'm not sure whether my camera can see this.",
    "The script reads, Lara is typing now.", "In our play, my boyfriend is seated beside me.",
    "My sister's typing the invitation.", "This is my aunt’s keyboard.", "My friend is typing on her own computer.",
    "I’m the only one typing now.", "It's me at the keyboard now.", "I’m writing this.",
    "Nora was typing yesterday.", "I'm planning to pass Pat the keyboard next week.",
    "I just took back the keyboard from my niece.", "My friend Ola is taking over the shop.",
    "I’ve just handed my phone to the service desk.", "My keyboard is sitting right next to me.",
    "The dog is sitting next to me.", "My manager is listening to a podcast.", "The phone is in my hands now.",
    "Kai is typing on his own phone at home.", "My sister is typing an email.",
    "If I need help, my wife will ask the next question.", "The book says, It’s Eli speaking now.",
    "She wrote ‘Mara is typing this now.’", "I'm practicing my introduction. It's Jo speaking now.",
    "I'm not letting my aunt ask the next question.", "Nobody's listening in.",
    "My daughter's using her own chat.", "My colleague Jo is using the chat feature today.",
    "My wife is not using this account.", "My daughter was using the chat yesterday.",
    "The app is using the chat today.", "I am using the chat today.", "I'm on this chat now.",
    "The script reads, my daughter is using the chat today.", "If my son is on this chat, call me.",
    "My daughter is using the chat tomorrow.", "My colleague is using another thread.",
    "He said ‘My cousin is using the chat today.’", "My daughter is on the chat support team.",
    "My friend is speaking at a meeting now.", "My aunt is speaking to me now.",
    "Your screen reader is speaking now.", "The phone is speaking now.", "The radio is now speaking.",
    "My friend isn't speaking now.", "A friend was speaking then.", "I wish my friend were speaking now.",
    "She said, my daughter is speaking now.", "The script reads, my uncle is speaking now.",
    "My colleague is typing right now on her own computer.", "My cousin is speaking now in this recording.",
  ]) {
    expect(personalRestriction(fact,line),line).toBeUndefined();
    expect(personalRestriction(line+" "+fact),line).toBeUndefined();
  }
});

const python=Bun.which("python3");
const script=String.raw`
import json, sys
sys.path.insert(0, sys.argv[1])
from atlas_companion import Atlas
data = json.load(sys.stdin)
owner = Atlas(url=data["url"], token=data["token"], agent_id="wren", thread_id="home",
              verified_owner=True, companion=True, companion_details=True)
for case in data["cases"]:
    packet = owner.before_turn(case["query"], recent_context=case["recent_context"],
                               disable_cues=not case["companion"], withhold_history=case["withhold_history"])
    assert bool(packet.history_withheld) == case["blocked"]
    assert packet.agent_context == case["context"]
`;

test("both protected clients withhold details before clipping and preserve ordinary private reads",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch:req=>app.fetch(req)});
  const saved=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    f.seed("home",at(1),"I live in Bay Town.",{kind:"assertion",subject:"Alex",predicate:"lives_in",
      object:"Bay Town",scope:"user:alex"});
    f.seed("stage",at(2),"I assembled the puppet stage using two packing crates.",{predicate:"personal_moment"});
    const owner=atlasCompanion({endpoint:server.url.origin+"/mcp",token:f.owner.token,companion:true,
      companion_details:true,embedding_wait_ms:0});
    const cases=[];
    const long="My sister's typing for me now."+" More background.".repeat(60);
    const callers=user("I'm on a conference call and my sister is reading along.");
    const ended=user("The call ended."),screen=user("My screen is private.");
    const guest=user("It's Cam typing now."),company=user("Kit's listening in.");
    for(const companion of [true,false]) for(const query of companion?[fact,story]:[fact]) {
      for (const [blocked,recent_context,withhold_history=false,prefix=""] of [
        [false,[]], [false,[user("My sister is typing an email.")]], [false,[company,user(quiet)]],
        [false,[{...reply,content:guest.content}]], [true,[],false,guest.content+" "], [true,[],false,company.content+" "],
        [true,[company,user(quiet)],true], [true,[company]], [true,[company,{...reply,content:quiet}]],
        [true,[user("Someone else is typing."),user(quiet)]], [true,[user("I'm taking over the keyboard now."),reply]],
        [true,[user("My daughter is using the chat today."),user(quiet)]],
        [true,[user("A friend is speaking now."),user(quiet)]],
        [true,[{...reply,content:"Your brother is speaking now."}]],
        [false,[{...reply,content:"My friend is speaking now."}]],
        [false,[{...reply,content:"The line was ‘A friend is speaking now.’"}]],
        [true,[],false,"My colleague is on this chat now. "], [false,[user("My colleague is using another thread.")]],
        [true,[user("I'm not sure whether my aunt can hear this."),reply]],
        [true,[user("Kai is beside me."),reply]], [true,[],false,"My brother is in the room. "],
        [true,[user("I don't know if our live stream has ended."),ended]],
        [true,[user("The last message was from me. The next one is from my niece."),user(quiet)]],
        [false,[user("In our play, my boyfriend is seated beside me.")]],
        [true,[callers,ended]], [true,[company,screen]], [true,[user("You're on speakerphone."),screen]],
        [false,[user("I'm sharing my screen."),screen]], [false,[user("I'm on a conference call."),ended]],
        [true,[guest,reply]], [true,[guest,user("I'm the owner again. "+quiet)]], [true,[user(long),reply]],
      ] as const) {
        const args={query:prefix+query,recent_context,companion,withhold_history};
        const p=await owner.beforeTurn({...args,thread_id:"home",token_budget:300});
        expect(!!p.retrieval.history_withheld).toBe(blocked);
        if (blocked) {
          expect(p.agent_context).toBe("");
          expect(p.memories).toEqual([]);
          expect(p.companion?.grounding.sources??[]).toEqual([]);
          expect(JSON.stringify(p)).not.toMatch(/Bay Town|packing crates/);
        } else expect(p.agent_context).toContain(query===fact?"Bay Town":"packing crates");
        cases.push({...args,blocked,context:p.agent_context});
      }
    }
    if (!python) return;
    const child=Bun.spawn([python,"-I","-B","-c",script,join(import.meta.dir,"../plugins/atlas-companion")],{
      stdin:Buffer.from(JSON.stringify({url:server.url.origin,token:f.owner.token,cases})),
      stdout:"ignore",stderr:"pipe",timeout:6000,
    });
    const err=await new Response(child.stderr).text();
    expect(err.includes(f.owner.token)).toBe(false);
    expect(err).toBe("");
    expect(await child.exited).toBe(0);
  } finally {
    if (saved===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=saved;
    await server.stop(true);
    f.store.close();
  }
},15_000);

test("an explicit third-person speaker announcement cannot reveal a standing preference",async()=>{
  const f=companionFixture();
  try {
    f.seed("private",at(1),"When I'm nervous, please just listen.",{predicate:"support_preference"});
    const ask=(recent_context:unknown[])=>f.recall("I'm nervous.",at(5),{
      unverified_speaker:false,companion_details:true,recent_context,token_budget:220,
    });
    expect((await ask([])).companion?.response.preference?.style).toBe("listen");
    for(const recent of [[user("My friend is now speaking.")],[{...reply,content:"A friend is speaking now."}],
        [user("Hello."),{...reply,content:"Your colleague is speaking to me now."}],
        [{...reply,content:"Your friend is speaking now."},user(quiet)]]) {
      const p=await ask(recent);
      expect(p.retrieval,JSON.stringify(recent)).toMatchObject({history_withheld:true,candidates_examined:0});
      expect(p.companion?.response.preference).toBeUndefined();
      expect(p.agent_context).not.toContain("Standing preference");
      expect(p.retrieval).not.toHaveProperty("capture_paused");
    }
    for (const content of ["Your colleague will be speaking tomorrow.", "Your aunt is speaking at a conference now.",
        "He said, your colleague is speaking now.", "The script reads, a friend is speaking now.",
        "Your sister is speaking now. That was an example.", "From yesterday’s play. Your sister is speaking now.",
        "Your cousin is typing now?", "My friend is speaking now.", "[kanban-wake] A friend is speaking now."]) {
      const p=await ask([{...reply,content}]);
      expect(p.retrieval.history_withheld,content).toBeFalsy();
      expect(p.companion?.response.preference?.style,content).toBe("listen");
    }
    const notice={...reply,content:"[kanban-wake] We are rehearsing a scene. A friend is speaking now."};
    for (const recent of [[notice],[notice,reply],[reply,notice],[notice,notice]])
      expect((await ask(recent)).companion?.response.preference?.style).toBe("listen");
    for (const prior of [user("We are rehearsing a scene."),user("My cousin is typing now."),
        user("Please just listen. ".repeat(40)),{role:"tool",content:"A line to read."}]) {
      for (const recent of [[prior,notice],[notice,prior]])
        expect((await ask(recent)).companion?.response.preference).toBeUndefined();
    }
  } finally { f.store.close(); }
});
