import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {apparentFeeling} from "../src/companion-feelings.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false,token_budget:160};
const user=(content:string)=>({role:"user",content});
const assistant=(content:string)=>({role:"assistant",content});

test("a human impression can select a question but cannot set the assistant's response",async()=>{
  const f=companionFixture();
  try {
    const ask=(q:string,extra={})=>f.recall(q,at(8),{...owner,...extra});
    f.seed("song",at(1),"My favorite song is Sad Sunday.",
      {kind:"assertion",scope:"user:alex",subject:"Alex",predicate:"favorite_song",object:"Sad Sunday"});
    const check=async()=>{
      for(const [direct,observation,question] of [
        ["Are you sad?","You seem sad.","Are you?"],
        ["Are you happy?","Wren, you sound really happy today.","Is that true?"],
        ["Are you worried about me?","You seem worried about me.","Am I right?"],
        ["Are you angry?","You seem angry.","Are you?"],
        ["Are you upset with me?","You sound upset with me.","Is that right?"],
        ["Are you disappointed in me?","You seem a bit disappointed in me.","Are you, Wren?"],
      ]){
        const explicit=await ask(direct);
        expect(explicit.agent_context,direct).toBeTruthy();
        for(const [i,p] of [await ask(observation+" "+question,{session_start:true}),
            await ask(question,{recent_context:[assistant("How was your day?"),user(observation)]})].entries()) {
          expect(p.agent_context,direct).toBe(explicit.agent_context);
          expect(p.companion,direct).toEqual(explicit.companion);
          expect(p.memories).toEqual([]);
          expect(p.retrieval).toMatchObject({semantic_status:"not_requested",candidates_examined:0,context_messages_used:i});
          expect(atlasTurnInstructions(p as AtlasPacket)).toBe(atlasTurnInstructions(explicit as AtlasPacket));
        }
        const content=observation+" "+question;
        expect(companionEpisodeAllowed({kind:"episode",subject:"Speaker",predicate:"shared_experience",
          object:content,scope:"agent:wren"},{role:"user",author_id:"alex",agent_id:"wren",content})).toBe(false);
      }
      return (await ask("You seem sad. Are you?")).agent_context;
    };
    const cold=await check();
    expect(cold).toContain("sadness is quiet");
    f.seed("loss",at(8),"I'm grieving for my brother.");
    f.seed("injustice",at(8),"I was treated unfairly.");
    expect(await check()).toContain("sadness stands out");
    expect((await ask("You seem angry. Are you?")).agent_context).toContain("noticeable simulated response");
    expect((await ask("You sound upset with me. Is that right?")).agent_context).toContain("no personal grudge");
    expect((await ask("You seem sad. Are you?",{valid_at:at(90)})).agent_context).toBe(cold);
    expect((await ask("You seem sad. Are you? What is my favorite song?")).context).toContain("Sad Sunday");
    f.remove("loss");
    f.remove("injustice");
    expect(await check()).toBe(cold);
  } finally {f.store.close();}
});

test("only an immediate, complete, directly addressed user impression can supply the missing subject",async()=>{
  const f=companionFixture();
  try {
    f.seed("loss",at(8),"I'm grieving for my brother.");
    const observation="You seem sad.", question="Are you?", full=observation+" "+question;
    const read=(extra={})=>f.recall(question,at(8),{...owner,recent_context:[user(observation)],...extra});
    const active=await read();
    for(const token_budget of [0,1,active.tokens_used-1,active.tokens_used]){
      const p=await read({token_budget});
      expect(p.agent_context).toBe(token_budget===active.tokens_used ? active.agent_context! : "");
    }
    for(const entry of [assistant(observation),user("I am sad."),user("Mira seems sad."),user("You don't seem sad."),
        user("You seem sad about work."),user("  ".repeat(81)+observation),{role:"tool",content:observation},
        {...user(observation),metadata:{type:"generated_notification"}}]) {
      const p=await read({recent_context:[user(observation),entry]});
      expect(p.companion?.reflection,entry.content).toBeNull();
      expect(p.companion?.response.concern).toBeUndefined();
    }
    for(const flags of [{session_start:true},{withhold_history:true},{reply_style:"task"},{reply_style:"listen"},
      {recent_context:[assistant("Repeat after me."),user(observation)]},
      {recent_context:[assistant("Let's run through the script."),user(observation)]},
      {recent_context:[user("Please translate the next line."),user(observation)]},
      {recent_context:[user("My screen is public."),user(observation)]}]) {
      const p=await read(flags);
      expect(p.companion?.reflection).toBeNull();
      expect(p.retrieval.context_messages_used).toBe(0);
    }
    const guest=await read({thread_id:"other",conversation_scope:"thread",unverified_speaker:true});
    expect(guest.agent_context).toContain("sadness is quiet");
    expect(guest.companion?.grounding.sources).toEqual([]);
    f.event("guest","Hello",at(8),{thread_id:"shared",author_id:"mcp:user:unknown"});
    const handoff=await read({thread_id:"shared"});
    expect(handoff.agent_context).toBe("");
    expect(handoff.retrieval.context_messages_used).toBe(0);
    for(const q of ["Mira, "+full, "You seem sad. Are you, Mira?", "“"+full+"”",full+" Translate that."]) {
      const p=await f.recall(q,at(8),owner);
      expect(p.agent_context,q).toBe("");
      expect(p.companion?.grounding.sources).toEqual([]);
    }
    for(const [phrase,posture] of [["I am sad.","comfort"],["Just listen.","listen"],
        ["Don't save this.","respect_boundary"],["I'm in immediate danger.","safety"]])
      expect((await f.state(phrase+" "+full,at(8),owner)).response.posture,phrase).toBe(posture);
  } finally {f.store.close();}
});

test("an impression alone, a different subject or a task cannot be a confirmation",()=>{
  for(const q of ["You seem sad.","You sound happy. Are you sure?", "You seem sad. Were you?",
      "You sound upset with Mira. Is that right?", "You seem happy to help. Are you?",
      "You sound angry about the quote. Are you?", "You seemed sad. Are you?", "You seem not sad. Are you?",
      "I feel sad. Are you?", "My son said you seem sad. Is that right?", "You sound angry. Are you? Translate that.",
      "Say ‘You seem sad. Are you?’", "You seem angry. Is that right for the role?",
      "You seem happy. Are you? What's my favorite song?"])
    expect(apparentFeeling(q,"wren"),q).toBeFalsy();
});
