import { test, expect } from "bun:test";
import { at, companionFixture } from "./companion-fixture.ts";

const details={companion_details:true,unverified_speaker:false};
const claim={predicate:"personal_moment"};
const request="At least tell me how I assembled that puppet stage.";
const account="I assembled the puppet stage using two packing crates.";
const purpose=" I want to try it with Dana.";

test("a first-person reminder keeps the actor and object separate from a trailing intention",async()=>{
  const f=companionFixture();
  try {
    const decoys=[
      "My sister assembled the puppet stage using red tape.",
      "I saw Dana assemble the puppet stage in the kitchen.",
      "We assembled the puppet stage using a clothes horse.",
      "I painted the puppet stage using leftover gloss.",
      "I assembled the puppet box with glue.",
      "Dana said, “I assembled the puppet stage using spoons.” I moved it inside.",
    ];
    for (const [i,text] of decoys.entries()) f.seed("alternative"+i,at(i+1),text,claim);
    const read=(query=request+purpose,extra={})=>f.recall(query,at(12),{...details,...extra});
    expect((await read()).companion?.recollections).toBeUndefined();
    f.seed("stage",at(8),account,claim);
    for(const q of [request+purpose,"Please just remind me how I assembled the puppet stage.",
        "Wren, tell me how I assembled the puppet stage.", "Could you tell me how I assembled that puppet stage?",
        "Show me how I assembled that puppet stage."]) {
      const result=await read(q);
      expect(result.companion?.recollections?.map(r=>r.source.event_id),q).toEqual(["stage"]);
      expect(result.agent_context,q).toContain(account);
      expect(result.agent_context,q).not.toContain("Dana");
    }
    f.seed("second",at(9),"I assembled the puppet stage with coat hangers.",claim);
    expect((await read()).companion?.recollections).toBeUndefined();
    f.remove("second");
    expect((await read()).agent_context).toContain(account);
    f.remove("stage");
    expect((await read()).companion?.recollections).toBeUndefined();
  } finally { f.store.close(); }
});

test("a method can follow the owner's description, with the same actor and effect",async()=>{
  const f=companionFixture();
  try {
    const query="At least tell me how we made that station clock chime. We'd like to do it again.";
    const text="Our station clock uses a hidden catch. You hear the chime when we pull the cord.";
    const read=()=>f.recall(query,at(9),details);
    for(const [i,line] of [
      text.replace("we pull","they pull"),text.replace("chime","click"),
      text.replace("Our","Her").replace("the cord","my cord"),text.replace("hear","never hear"),
      text.replace("station","kitchen"),
    ].entries()) f.seed("other"+i,at(i+1),line,claim);
    expect((await read()).companion?.recollections).toBeUndefined();
    f.seed("clock",at(7),text,claim);
    expect((await read()).agent_context).toContain(text);
  } finally { f.store.close(); }
});

test("a request for advice, attributed question or exclusion cannot open the reminder",async()=>{
  const f=companionFixture();
  try {
    f.seed("stage",at(1),account,claim);
    const read=(query:string,extra={})=>f.recall(query,at(12),{...details,...extra});
    for(const query of [
      "Remind me how to assemble that puppet stage.", "Tell me how I could have assembled that puppet stage.",
      "Remind   me  how to assemble that puppet stage.",
      "Please show me how I can assemble the puppet stage.", "At least tell me how I should assemble this puppet stage.",
      "Can you remind me how a puppet stage works?", "Remind me why puppet stages use curtains.",
      "Remind me how she assembled the puppet stage.", "Dana, tell me how I assembled the puppet stage?",
      "Dana, could you tell me how I assembled the puppet stage?",
      "Translate this. "+request,"“"+request+"”",request+" She asked that.",request+" That's a line for my script.",
      request+" Don't answer that.",request+" Yes or no only.",request+" Leave out the details.",
      request+" I want to try it with Dana. Don't use my memories.",
      "I'm sharing my screen. "+request,request+" Who is in the room?",
    ]) {
      const result=await read(query);
      expect(result.companion?.recollections,query).toBeUndefined();
      expect(JSON.stringify(result),query).not.toContain("packing crates");
    }
    const recent_context=[{role:"user",content:"I was thinking about our previous visit."}];
    expect((await read("Remind me how a puppet stage works?",{recent_context})).companion?.recollections).toBeUndefined();
    for(const options of [{companion_details:false},{unverified_speaker:true,conversation_scope:"thread"},
      {token_budget:5},{reply_style:"task"}])
      expect((await read(request+purpose,options)).agent_context).not.toContain("packing crates");
  } finally { f.store.close(); }
});
