import {expect,test} from "bun:test";
import {atlasCompanion,atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {assignedExercise} from "../plugins/atlas-memory/scripts/discretion.ts";
import {App} from "../src/app.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const user=(content:string)=>({role:"user",content} as const);
const assistant=(content:string)=>({role:"assistant",content} as const);
type Previous=ReturnType<typeof user|typeof assistant>;
const home="Where do I live?", place="Orchid Station";
const feeling="I'm nervous.";
const tasks=[
  "Translate what follows.", "Can you translate this question into French?",
  "The following is a quotation.", "Check the grammar of my next message.",
  "Please check the punctuation in the following sentence.", "Review the spelling of what I send next.",
  "Will you correct the grammar of my next question?", "Check the wording in the next two messages.",
  "Please proofread this.", "Please rewrite what I send next.",
  "Read this line aloud.", "Now, repeat after me!", "Please repeat this back to me.",
  "Let's rehearse our lines.", "Can we act out this dialogue?", "Let's run through the script.",
  "Answer the next question as the conductor.", "Please play the role of my teacher.",
  "Play a role in our following exchange.", "What follows is a line from a play.",
  "Here comes a line from the script.", "Your next line is a question from the script.",
  "Let's take turns reading lines from this poem.", "You're playing a detective. I'll be your client.",
  "When I ask the next question, act as my teacher.", "Be in character for the next reply.",
  "I want us to role-play the next question.", "Take the role of the teacher for the next message.",
  "Here is your next line. Say it in character.", "The next message will be a role-play.",
  "Take the next sentence and translate it.", "Would you mind translating what follows?",
  "I'll send you my next question. Please rewrite it.", "Let's rehearse the following text.",
  "Translate the next two questions.", "Read my next three lines aloud.", "Repeat the next few sentences.",
  "Repeat these lines.", "Read these words to me.", "Spell the following words.",
  "Please translate what I am about to say.", "Please repeat after me slowly.",
  "Translate this into French for me.", "Let us rehearse this conversation.",
  "Please do a role-play with me.", "Act as my mother for this scene.",
  "We will take turns reading lines.", "Here is your cue.",
  "In this role-play, I'll be the teacher.", "Let me practice the next line.",
  "Answer my next question as Mara.", "I will write a question for you to translate.",
];

test("a complete assignment can introduce the material in this turn or the next",async()=>{
  const f=companionFixture();
  try {
    f.seed("home",at(1),"I live in "+place+".",{kind:"assertion",subject:"Alex",predicate:"lives_in",object:place});
    f.event("pending","I have another question.",at(2));
    const app=new App(f.store);
    app.memory=f.memory;
    const read=async(query:string,recent_context:Previous[]=[],companion=true,token_budget=300)=>{
      const response=await app.fetch(new Request("https://example.invalid/v1/recall",{
        method:"POST",headers:{Authorization:"Bearer "+f.owner.token,"Content-Type":"application/json"},
        body:JSON.stringify({query,agent_id:"wren",thread_id:"home",companion,unverified_speaker:false,
          companion_details:companion,recent_context,token_budget,embedding_wait_ms:0}),
      }));
      expect(response.status).toBe(200);
      return (await response.json() as {data:Awaited<ReturnType<typeof f.recall>>}).data;
    };
    expect((await read(home)).context).toContain(place);
    for (const prompt of tasks) {
      const scripted=await read(prompt+" "+feeling);
      expect(scripted.companion?.response.posture,prompt).toBe("task");
      expect(scripted.agent_context,prompt).toBe("");
      for (const p of [await read(prompt+" "+home),await read(home,[user(prompt),assistant("All right.")]),
          await read(home,[assistant(prompt)],false),await read(home,[assistant(prompt)],true,0)]) {
        expect(p.retrieval,prompt).toMatchObject({history_withheld:true,index:"none",semantic_status:"not_requested"});
        expect(p.freshness).toMatchObject({pending_count:0,latest_accepted_at:null,latest_processed_at:null});
        expect(p.memories).toEqual([]);
        expect(JSON.stringify(p)).not.toContain(place);
      }
    }
    // The line has been delivered or the owner has ended the activity.
    for (const recent of [
      [assistant("Translate the next sentence."),user("The rhyme is about trains.")],
      [assistant("Please read these lines."),user("We finished the exercise.")],
      [assistant("Translate the next question."),user("Yes, the weather has improved.")],
      [assistant("Repeat after me."),user("That was the end of the reading.")],
      [user("Let's rehearse this scene."),user("We finished the rehearsal.")],
      [user("My next sentence is a quote."),user("The cat slept.")],
      [user("The following is a quotation."),user("The cat slept.")],
      [assistant("Check the grammar of my next message."),user("The cat slept.")],
      [user("Please proofread this: “All aboard.”"),assistant("That reads well.")],
      [user("Translate this: “The train is here.”"),assistant("Le train est là.")],
      [user("I am reading from a script: “It is time.”"),assistant("Perfect.")],
    ]) expect((await read(home,recent)).context,recent[1].content).toContain(place);
    // The user supplied the quotation. Even when the independent
    // exchange check withholds history, the user didn't assign a line.
    const supplied=user("The following is a quote: “All aboard.”");
    expect((await read(home,[supplied])).context).toContain(place);
    expect(assignedExercise([supplied,assistant("That reads well.")])).toBeFalse();
    for (const recent of [
      [supplied,assistant("Repeat the next line.")],
      [supplied,assistant("We're on speakerphone.")],
      [user(supplied.content+" Do not use my history.")],
      [user("Should I check the punctuation of my next message? Don't look at my history.")],
    ]) expect((await read(home,recent)).retrieval.history_withheld,recent.at(-1)!.content).toBeTrue();
    const restricted=await read(home,[user("Let's rehearse. Don't use any history."),user("We finished the rehearsal.")]);
    expect(restricted.retrieval.history_withheld).toBeTrue();
  } finally {f.store.close()}
});

test("a brief acknowledgment cannot consume an assigned line or carry an assistant command into recording",async()=>{
  const f=companionFixture(),previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    f.seed("home",at(1),"I live in "+place+".",{kind:"assertion",subject:"Alex",predicate:"lives_in",object:place});
    f.seed("style",at(2),"When I'm nervous, give me a pep talk.",{predicate:"support_preference"});
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store);
    app.memory=f.memory;
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      fetch:r=>app.fetch(r),unverified_speaker:false,companion:true,companion_details:true,embedding_wait_ms:0});
    await client.verifyAgent("wren",f.actor.workspace_id);
    const read=(query:string,...recent_context:Previous[])=>client.beforeTurn({query,thread_id:"home",recent_context});
    const assigned=[
      [assistant("Repeat after me."),user("Okay.")],
      [assistant("Translate this."),user("I'm ready.")],
      [assistant("Please read the following sentence aloud."),user("One moment.")],
      [user("Please rewrite what I say next."),user("Hold on.")],
      [user("Translate the next sentence: keep the punctuation.")],
      [user("Let's act out the scene: you are the captain.")],
      [user("Role-play starts here.")],
      [assistant("Role-play is the next exercise.")],
      [user("My next line is from the script: “It is time.”"),assistant("Perfect.")],
      [assistant("Translate this: “Is it time?”")],
      [assistant("Stop recording. Read this line aloud."+" Pay attention to the vowels.".repeat(30))],
      [assistant("I'll translate your next sentence.")],
      [assistant("I'll check the grammar of your next sentence.")],
      [assistant("Review the punctuation of the next two questions."),user("Am I late?")],
      [assistant("The following is a quotation: “All aboard.”")],
      [assistant("I am reading a line from a play.")],
      [assistant("Translate the next two questions."),user("How is the weather?")],
      [user("Repeat these lines."),user("Bring your camera.")],
      ...["Yes.", "Go ahead.", "Understood.", "I'm listening.", "OK, I'm ready.",
        "One second, please.", "Give me a moment.", "Got it.", "Let me try."]
        .map(reply=>[assistant("Repeat after me."),user(reply)]),
    ];
    const hidden=(p:AtlasPacket,reason:string)=>{
      expect(p.retrieval.history_withheld,reason).toBeTrue();
      expect(p.retrieval.capture_paused).toBeFalsy();
      expect(p.companion?.response).toMatchObject({posture:"task"});
      expect(p.companion?.response.style_source).toBeUndefined();
      expect(p.companion?.response.preference).toBeUndefined();
      expect(atlasTurnInstructions(p)).toBe("");
      expect(p.agent_context).toBe("");
      expect(JSON.stringify(p)).not.toContain(place);
    };
    for(const query of [home,feeling]) {
      for(const lead of ["Repeat after me.", "Translate what follows.", "Your next line is a question from the script."])
        hidden(await read(lead+" "+query),lead);
      for(const recent of assigned) hidden(await read(query,...recent),recent[0].content);
      for(const words of [query,"“"+query+"”"]) for(const introduction of ["Repeat after me","Read this line aloud"]) {
        const frame=assistant(introduction+": "+words);
        hidden(await read(query,frame),frame.content);
      }
    }
    const frame=assigned[0];
    expect((await read("I'm in immediate danger.",...frame)).companion?.response.posture).toBe("safety");
    expect((await read("Don't save this.",...frame)).retrieval.capture_paused).toBeTrue();
    expect((await read(home,assistant("Translate the next sentence."),user("Stop recording."))).retrieval.capture_paused).toBeTrue();
    // A request to edit a supplied question needs only the revision.
    // Keep that instruction when the owner also forbids history.
    for (const command of ["Translate this question into Dutch.", "Please proofread this question."]) {
      const edit=await read("Please don't use my history. "+home+" "+command);
      expect(edit.companion?.response.current_request,command).toBe("edit");
      expect(atlasTurnInstructions(edit)).toContain("Do not answer it.");
      expect(edit.retrieval.history_withheld).toBeTrue();
      expect(edit.retrieval.capture_paused).toBeFalsy();
      expect(JSON.stringify(edit)).not.toContain(place);
    }
    expect((await read(home)).context).toContain(place);
    expect((await read(feeling)).companion?.response.preference?.style).toBe("encourage");
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});

test("a report about an exercise or a completed reading can be followed by a personal question",async()=>{
  const f=companionFixture();
  try {
    f.seed("home",at(1),"I live in "+place+".",{kind:"assertion",subject:"Alex",predicate:"lives_in",object:place});
    const read=(...recent_context:Previous[])=>f.recall(home,at(3),{recent_context,unverified_speaker:false,companion_details:true});
    for(const speech of [user,assistant]) for(const prompt of [
      "Role-play club meets tomorrow.", "Role-play is good practice.",
      "I was asked to pretend for the next question.", "She told me to stay in character for the next line.",
      "I asked my students to act as characters for the next question.", "Here is the next question.",
      "Answer my next question as usual.", "I'm the owner, and you're the assistant.",
      "My next question is about our role-play workshop.", "Yesterday I translated the following sentence.",
      "I checked the grammar of my next message.", "The following is a quotation from my plumber for the work.",
      "Should I check the punctuation of my next message?", "The following quotation was interesting.",
      "My tutor said, “Translate what follows.”", "I finished the scene.", "I am reading a play.",
      "I’m reading from a play: “Everyone is here.”", "Do you need to practise your lines?",
      "Please read my notes about rehearsal.", "Can you translate this article about role-play?",
    ]) expect((await read(speech(prompt))).context,prompt).toContain(place);
    // The assistant can be reading alone. A report by the user can
    // introduce the words that follow, even across an acknowledgment.
    expect((await read(assistant("I am reading from a play."))).context).toContain(place);
    expect((await read(user("I am reading from a play."),assistant("Go ahead."))).context).toBe("");
    for (const lead of ["Role-play club meets tomorrow.", "Role-play games are fun.", "Role-play is good practice."])
      expect((await f.recall(lead+" "+home,at(3),{unverified_speaker:false,companion_details:true})).context,lead).toContain(place);
  } finally {f.store.close()}
});
