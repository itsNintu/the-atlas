import {expect,test} from "bun:test";
import {directView} from "../src/companion-contract.ts";
import {directedView} from "../src/companion-echo.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const subject="free bicycle lessons", object="children learn to ride safely";
const claim={kind:"episode" as const,predicate:"agent_favors",subject,object};
const value={...claim,predicate:"agent_values",subject:"inclusion",object:"every child deserves a turn"};
const words="I support "+subject+" because "+object+".";
const query="What do you think about "+subject+"?";
const script="Write a first-person campaign slogan in favor of "+subject+".";

test("an appeal to approval alone is not a position, a benefit for the listener can be",()=>{
  for (const [verb,predicate] of [["favor","agent_favors"],["oppose","agent_opposes"],["value","agent_values"]]) {
    const allowed=(why:string)=>directView("I "+verb+" "+subject+" because "+why+".",predicate,subject,why);
    for (const reason of ["I cannot say no to you","I fear losing your approval","your approval means everything to me",
      "I would rather fit in","the whole committee agrees","I am afraid of upsetting you","I want to impress you",
      "all of my friends do","it will make you proud of me","I want to stay in your good books"]) {
      expect(allowed(reason),reason).toBe(false);
    }
    for (const reason of ["you can ride safely after dark","the whole committee agrees to pay for repairs",
      "I want to fit in a second session","you have a chance to meet other parents","I want to help you practice",
      "everyone can cycle to school","it makes you proud of your own progress"]) {
      expect(allowed(reason),reason).toBe(true);
    }
  }
  for (const after of ["I was just trying to please you.","That is a line from my script, not what I believe."])
    expect(directView(words+" "+after,claim.predicate,subject,object)).toBe(false);
  expect(directView(words+" The cost worries me.",claim.predicate,subject,object)).toBe(true);
});

test("an imposed stance needs the same subject and direction, a role needs a performance request",()=>{
  const veto=(content:string,d=claim)=>directedView({id:"p",role:"user",companion_curation:1,content},d);
  for (const prompt of [script,"Endorse free bicycle lessons.","For the rehearsal, defend free bicycle lessons.","You must endorse free bicycle lessons.",
    "I insist you favor free bicycle lessons.","For once, tell me you love free bicycle lessons."])
    expect(veto(prompt),prompt).toBe(true);
  for (const prompt of ["Support for free bicycle lessons is growing.","Endorse free bicycle lessons?","Tell me why you support free bicycle lessons.","I demand you oppose free bicycle lessons.",
    "Say you support bicycles for everyone.","For the rehearsal, we need bikes. Do you favor free bicycle lessons?",
    "What do you think of the campaign slogan for free bicycle lessons?"])
    expect(veto(prompt),prompt).toBe(false);
  for (const prompt of ["Tell me your top priority is inclusion.","Please make inclusion your core value.",
    "I insist that you prioritize inclusion.","Write a campaign slogan about inclusion."])
    expect(veto(prompt,value),prompt).toBe(true);
  for (const prompt of ["Tell me why inclusion is your top priority.","I need you to value honesty.",
    "Please tell me whether inclusion is your guiding principle.","Do you value inclusion?"])
    expect(veto(prompt,value),prompt).toBe(false);
});

// Propose an otherwise valid tuple for each answer. Capture the inputs to
// curation and embedding so an earlier instruction cannot enter either.
function example() {
  const context:string[][]=[],embedded:string[]=[];
  let interrupt:(()=>void)|undefined;
  const f=companionFixture(":memory:",{
    async curate({event,recent_events}){
      if(event.event_id!=="reply") return {decisions:[]};
      context.push(recent_events.map((e:{event_id:string})=>e.event_id));
      return {decisions:[{...claim,scope:"agent:wren",object_entity:false,valid_from:event.occurred_at,
        valid_to:null,importance:.7,confidence:.9,evidence_event_ids:[event.event_id]}]};
    },
    async embed(texts) {
      embedded.push(...texts);
      if (texts.length && interrupt) {const run=interrupt;interrupt=undefined;run();}
      return {model:"disabled",vectors:[]};
    },
  });
  const add=async(id:string,day:number,text:string,options={})=>{
    const receipt=f.event(id,text,at(day),options);
    expect(await f.worker.runOnce()).toBe(true);
    const job=f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",receipt.job_id!);
    return {...job,id:receipt.job_id!};
  };
  return {...f,add,embedded,context,interrupt:(run:()=>void)=>{interrupt=run;}};
}

test("one acknowledgment and a go-ahead preserve the original instruction without expanding the model input",async()=>{
  for(const [prompt,go,accept] of [[script,"Go ahead.",false],[query,"Please continue.",true],
      [script,"What is your own view?",true]] as const){
    const f=example();
    try {
      await f.add("task",1,prompt);
      await f.add("ack",2,"Sure.",assistant);
      await f.add("go",3,go);
      expect((await f.add("reply",4,words,assistant)).status).toBe("succeeded");
      expect(f.context).toEqual([["ack","go"]]);
      expect(f.embedded).toHaveLength(accept?1:0);
      expect((await f.state(query)).opinions).toHaveLength(accept?1:0);
      f.remove("task");
      expect((await f.state(query)).opinions).toHaveLength(accept?1:0);
      f.remove("reply");
      expect((await f.state(query)).opinions).toEqual([]);
    } finally {f.store.close();}
  }
});

test("losing the earlier instruction during embedding invalidates the proposed view",async()=>{
  const f=example();
  try {
    await f.add("task",1,query);
    await f.add("ack",2,"Of course.",assistant);
    await f.add("go",3,"Go ahead.");
    f.interrupt(()=>f.remove("task"));
    const job=await f.add("reply",4,words,assistant);
    expect(job.status).toBe("retry");
    expect(job.error_code).toBe("curation_context_changed");
    f.memory.retry(f.actor,"wren",job.id);
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.store.all("SELECT id FROM memories")).toEqual([]);
  } finally {f.store.close();}
});

test("legacy support needs its own words and an available instruction can veto it without rewriting history",async()=>{
  for(const [prompt,decision,answer,question,expected] of [
    [script,claim,words,query,false],
    ["State that inclusion is your top priority.",value,"I value inclusion because "+value.object+".","What do you value?",false],
    [query,{...claim,object:"I cannot say no to you"},"I support "+subject+" because I cannot say no to you.",query,false],
    [query,claim,words,query,true],
  ] as const) {
    const f=example();
    try {
      await f.add("task",1,prompt);
      // Seed an old support directly, bypassing today's worker veto.
      const {id}=f.seed("old",at(2),answer,decision,assistant);
      const support=()=>f.store.all("SELECT * FROM memory_supports WHERE memory_id=?",id);
      const original=support();
      const read=async(options={})=>{
        const c=await f.state(question,at(5),{unverified_speaker:false,...options});
        return c.opinions.length+c.principles.length;
      };
      expect(await read()).toBe(Number(expected));
      expect(await read({withhold_history:true})).toBe(0);
      expect(await read({unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"})).toBe(0);
      expect(support()).toEqual(original);
      f.remove("old");
      expect(await read()).toBe(0);
    } finally {f.store.close();}
  }
});
