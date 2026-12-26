import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {parseSupport,supportMatch} from "../src/companion-support.ts";
import {limitedReviewRequest,suppliedReview} from "../src/companion-support-review.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const quote="Please just listen. The old clock is ticking.";
const pitch="Would you review my pitch for our music society?";
const look="Can you look over my sketch of a lighthouse and tell me what you think?";
const cases=[
  {
    source:"Whenever you review my pitches, be direct.",style:"candid",guide:/frank and specific/,
    yes:[pitch+" My whole pitch is “"+quote+"”",
      'What do you think of my pitch? The entire pitch reads "Sign up early!"',
      pitch+' The pitch is "Meet the musicians."'],
    no:[pitch+" His pitch is “"+quote+"”",pitch+" The whole poster is “"+quote+"”",
      pitch+" The whole pitch by Elena is “"+quote+"”",pitch+" My friend's pitch is “"+quote+"”",
      pitch+" The original version of my pitch is “"+quote+"”",
      pitch+" My whole pitch for the fair is “"+quote+"”",
      pitch+' The pitch is “A line.” “A second line.”',
      pitch+' The pitch is “No closing quote.',pitch+' The pitch is “  ”',
      "Would you review our pitch? My whole pitch is “"+quote+"”",
      "Would you review my pitches? The pitch is “"+quote+"”",
      "Did you see my pitch? The whole pitch is “"+quote+"”"],
    previous:["The pitch belongs to Ren.","My friend wrote this pitch.","I copied that pitch.","The pitch is my friend's."],
    unrelated:["The pitch belongs to me.","My teacher wrote a pitch for the festival."],
  },
  {
    source:"When I ask you to review my sketches, say where your eye goes first.",style:"visual_focus",guide:/ask to see/i,
    yes:[look,"Please take a look at my sketch of the ferry and give me feedback.",
      "What do you think of my sketch of a lighthouse?","Would you review my sketches of the ferry?"],
    no:[look.replace("my","our"),look.replace("my","her"),look.replace("my","my friend's"),
      look.replace("a lighthouse","a lighthouse by Elmo"),look.replace("a lighthouse","a lighthouse and my poster"),
      look.replace("sketch","comedy sketch"),look.replace("sketch","photo"),
      look.replace("what you think","one thing you like"),"How does my sketch of a boat sound?",
      "What would you change about my sketch of a boat?", "Can you look over my sketch of a cave?",
      "Can you look over my sketch of a cave and draw a new one?",
      "I can't send my sketch today. Could you tell me how to check my own shading?"],
    previous:["The sketch is not mine.","My brother drew this sketch.","I copied my sketch of a lighthouse.",
      "The sketch was actually my roommate's.","It was painted by Chris."],
    unrelated:["I drew my sketch.","I copied my sketch of a cabin."],
  },
] as const;

for (const {source,style,yes,no,previous,unrelated,guide} of cases) {
  test("one direct invitation keeps the owner's work separate from the response style — "+style,async()=>{
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("saved",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e),source).toBeTrue();
      const rule=parseSupport(source,"wren")!;
      const read=(q:string,extra={})=>f.recall(q,at(7),{...owner,...extra});
      for (const q of yes) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{role:"user",event_id:"saved"}});
        const instructions=atlasTurnInstructions(p as AtlasPacket);
        expect(instructions,q).toMatch(guide);
        expect(p.agent_context+instructions).not.toContain(source);
        expect(p.agent_context+instructions).not.toMatch(/lighthouse|music society|clock|please just listen/i);
      }
      const query=yes[0];
      for (const q of [...no,...cases.filter(r=>r.style!==style).flatMap(r=>r.yes),
          "Translate this. "+query,"My cousin asks, "+query,"Nia, "+query,"“"+query+"”",
          query+" This time, tell me one positive thing and save the criticism.",
          query+" Only comment on the colors.",query+" No feedback today.",query+" My cousin made it instead."])
        expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(0);
      for (const opts of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{token_budget:1},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},
          ...[...previous,"My next question is a quote.","Just give me one strength.","Just say what you like.","We're rehearsing."].map(content=>({recent_context:[{role:"user",content}]}))]) {
        const p=await read(query,opts);
        expect(p.companion?.response.preference,JSON.stringify(opts)).toBeUndefined();
        expect(p.agent_context).not.toContain("Standing preference");
      }
      for (const content of unrelated)
        expect((await read(query,{recent_context:[{role:"user",content}]})).companion?.response.preference?.style,content).toBe(style);
      expect((await read(query+" Just mention one strength today.")).companion?.response.preference).toBeUndefined();
      expect((await read(query)).companion?.response.preference?.style).toBe(style);
      f.remove("saved");
      expect((await read(query)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("a qualified sketch preserves the scope of an omitted withdrawal",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    f.seed("broad",at(1),cases[1].source,episode);
    const current=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.source.event_id;
    expect(await current(look)).toBe("broad");
    f.event("stop","I withdraw my request for when I ask for feedback on my sketch of a lighthouse.",at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await current(look)).toBeUndefined();
    expect(await current(look.replace("lighthouse","castle"))).toBe("broad");
    f.remove("stop");
    expect(await current(look)).toBe("broad");
  } finally {f.store.close()}
});

test("the request outside a quoted work determines whether it needs a specific response",()=>{
  const direct='would you critique my tagline for the zoo? the full tagline reads "only tell me what works."';
  for (const q of [direct,pitch.toLowerCase(),...cases[0].yes.map(s=>s.toLowerCase())]) {
    expect(suppliedReview(q),q).toBeTrue();
    expect(limitedReviewRequest(q),q).toBeUndefined();
  }
  for (const q of [direct+" this time, could you highlight one weakness and leave the rest for later?",
      "just tell me what you like. "+direct,
      pitch.toLowerCase()+' my pitch is “open the gates.” please pick out just one strength.']) {
    expect(limitedReviewRequest(q),q).toBe("review");
    expect(suppliedReview(q),q).toBeFalse();
  }
  for (const q of [direct+" what did i tell you before?",direct+" only tell me what works and recall my old pitch.",
      "what did you think of my pitch last time?",'could you review my pitch for our previous meeting? my pitch is "time."',
      'he said "will you critique my slogan?"',direct.replace("tagline reads","slogan reads"),direct.replace("my tagline","our tagline")]) {
    expect(suppliedReview(q),q).toBeFalse();
    expect(limitedReviewRequest(q),q).toBeUndefined();
  }
});

test("a request to self-check an unavailable image needs its own target and question",()=>{
  const check="would you help me with my photo of the harbor? i cannot send it right now. how can i tell if the old pier stands out?";
  for (const q of [check,
      "could you review my sketch? i can't share the image today. instead of critiquing it, could you show me how to check whether it is clear?"])
    expect(limitedReviewRequest(q),q).toBe("self_check");
  for (const q of [check.replace("help me with","recall"),check.replace("my photo","their photo"),
      check.replace("cannot","can"),check.replace("old pier","old pier i mentioned"),check+" where did i take the photo?",
      check.replace("the harbor","the harbor by rosie"),check.replace("stands out","was in my earlier photo")])
    expect(limitedReviewRequest(q),q).toBeUndefined();
});

test("a review may use a style but never a saved fact in place of the submitted work",async()=>{
  const f=companionFixture();
  try {
    const read=(q:string,extra={})=>f.recall(q,at(7),{...owner,...extra});
    for (const [i,name] of ["pitch","sketch","photo"].entries()) {
      f.seed("place-"+i,at(1),"My "+name+" is in an amber folder.",
        {kind:"assertion",subject:"Alex",predicate:name+"_location",object:"an amber folder"});
    }
    for(const {source,style} of cases) f.seed(style,at(2),source,episode);
    const submitted=pitch+" The whole pitch is “Music for everyone.”";
    const missing="Could you help me with my sketch of a garden? I can't share the image today. How can I tell if the fountain stands out?";
    const limited=submitted+" Please highlight one strength and save the rest for later.";
    for (const [q,expected] of [[submitted,"candid"],[look,"visual_focus"],[missing,undefined],[limited,undefined]] as const) {
      for (const extra of [{},{companion:false,companion_details:false},{reply_style:"task"},{companion_details:false}]) {
        const p=await read(q,extra);
        expect(p.memories,q+JSON.stringify(extra)).toEqual([]);
        expect(p.context,q).toBe("");
        expect(p.agent_context??"",q).not.toContain("amber");
        expect(p.companion?.response.preference?.style,q).toBe(Object.keys(extra).length ? undefined : expected);
        if (!expected) {
          expect(p.retrieval,q).toMatchObject({history_withheld:true,semantic_status:"not_requested",index:"none",candidates_examined:0});
          expect(p.freshness.latest_processed_at).toBeNull();
        }
      }
    }
    // A question about storing the work is an ordinary recall request.
    for (const name of ["pitch","sketch"])
      expect((await read("Where do I keep my "+name+"?")).context).toContain("amber folder");
  } finally {f.store.close()}
});

test("the review parser can load as the first module in a fresh process",()=>{
  const probe=Bun.spawnSync([process.execPath,"--no-env-file","--no-install","-e",
    "import {reviewLabel} from './src/companion-support-review.ts'; if (reviewLabel('review my poem')?.name!=='poem') throw Error('label');"],
    {cwd:import.meta.dir+"/..",stdout:"pipe",stderr:"pipe"});
  expect(probe.stderr.toString()).toBe("");
  expect(probe.exitCode).toBe(0);
});
