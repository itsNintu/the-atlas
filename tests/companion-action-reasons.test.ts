import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

// A partial can repeat the entire action. A different action can have
// a reason. Neither answers why the owner did this particular thing.
const cases=[
["Why did I stop polishing the wooden table halfway through?",
 "I stopped polishing the wooden table halfway through because I heard thunder.",
 "I stopped polishing the wooden table halfway through. I opened the window.",
 "I stopped polishing the wooden floor halfway through because I heard thunder. The wooden table was nearly ready."],
["During the festival, why did we take down the banners in the courtyard?",
 "We took down the banners in the courtyard during the festival because the wind was too strong.",
 "We took down the banners in the courtyard during the festival. I packed them in a box.",
 "We took down the banners in the hall during the festival because the wind was too strong. I left the courtyard early."],
["Why did I move a ladder up to the balcony on cleaning day?",
 "On cleaning day I moved a ladder up to the balcony to trim the roses.",
 "I moved a ladder up to the balcony on cleaning day. It was heavy.",
 "I moved a ladder down to the garden on cleaning day to trim the roses. I was on the balcony earlier."],
["Why did I change gloves after I opened the parcel?",
 "I changed gloves after I opened the parcel. It was because the lining had ripped.",
 "I changed gloves after I opened the parcel. I had new gloves ready.",
 "I changed jackets after I opened the parcel because the lining had ripped. I still had my gloves."],
["Why did I put away the folding chairs before dinner?",
 "I put the folding chairs away before dinner because we needed the floor space.",
 "I put away the folding chairs before dinner. They were heavy.",
 "I put away the folding tables before dinner because we needed space. I piled the folding chairs nearby."],
["Why did we start building the model during the holiday?",
 "Because we had more time, we started building the model during the holiday.",
 "We started building the model during the holiday. I put the glue away later.",
 "We stopped building the model during the holiday because we ran out of glue."],
["Why did I switch trains at the bridge?",
 "I switched trains at the bridge because the tunnel was blocked.",
 "I switched trains at the bridge. I found a window seat.",
 "I switched seats at the bridge because I needed more room. I watched the trains roll in."],
["Why did I put off repairing my bicycle?",
 "I put off repairing my bicycle because I had a flat tire.",
 "I put off repairing my bicycle. I played the guitar instead.",
 "I put off repairing the garage door because I was busy. I fixed my bicycle in the morning."],
["Why did we keep replacing the fuses in our garage?",
 "We kept replacing the fuses in our garage because the fridge kept tripping them.",
 "We kept replacing the fuses in our garage. I got a new box for them.",
 "We kept replacing the bulbs in our garage because they kept cracking. I still had fuses left."],
] as const;

for (const [question,answer,partial,other] of cases) {
  test("only the matching action and explanation can answer "+question,async()=>{
    const f=companionFixture();
    try {
      const add=(id:string,day:number,message:string)=>{
        const {decision,e}=f.seed(id,at(day),message,{predicate:"personal_moment"});
        expect(companionEpisodeAllowed(decision,e),message).toBeTrue();
      };
      const read=async(hit:boolean,extra={})=>{
        const p=await f.recall(question,at(9),{valid_at:undefined,companion_details:true,
          unverified_speaker:false,token_budget:220,...extra});
        expect(p.companion?.recollections?.map(x=>x.source.event_id)??[],question).toEqual(hit ? ["answer"] : []);
        expect(p.agent_context).not.toContain(partial);
        expect(p.agent_context).not.toContain(other);
        expect(p.agent_context!.includes(answer)).toBe(hit);
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      };
      add("answer",2,answer);
      await read(true);
      add("partial",4,partial);
      add("other",6,other);
      await read(true);
      await read(false,{withhold_history:true});
      await read(false,{companion_details:false});
      await read(false,{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"});
      await read(false,{token_budget:1});
      const offered:string[]=[];
      f.memory.reader={enabled:()=>true,async score(request){
        offered.push(...request.texts);
        return undefined;
      }};
      await read(true);
      f.remove("answer");
      await read(false);
      f.remove("partial");
      await read(false);
      expect(offered.every(text=>text===answer)).toBeTrue();
    } finally {f.store.close()}
  });
}

test("a related action, missing detail or uncertain cause cannot complete a why question",()=>{
  const q="Why did we take off the red covers after the meeting?";
  for (const text of [
    "We took off the red covers after the meeting because of a leak.",
    "We took the red covers off after the meeting because we didn't want them to fade.",
    "We took the red covers off after the meeting because I thought we could wash them.",
    "After the meeting, we took the red covers off to air the seats.",
    "We took the red covers off after the meeting. It was because the room was warm.",
    "Because the sun was out, we took off the red covers after the meeting.",
  ]) expect(passageRelevant(q,text),text).toBeTrue();
  for (const text of [
    "We put on the red covers after the meeting because the sun was out.",
    "We took off the red covers before the meeting because of a leak.",
    "I took off the red covers after the meeting to air the seats.",
    "We took the red covers after the meeting because of a leak.",
    "We took off the red covers after the meeting and closed the windows because it rained.",
    "We took off the red covers after the meeting. I closed the windows because it rained.",
    "We took off the red covers after the meeting. I forget why.",
    "We took off the red covers after the meeting, maybe because it rained.",
    "We nearly took the red covers off after the meeting because of a leak.",
    "We took the red covers off after the meeting because of a leak. I made that up.",
    "We took off the red covers after the meeting because of something.",
    "Because it rained, I moved the chairs and we took off the red covers after the meeting.",
    "A friend assumed we took off the red covers after the meeting because of a leak.",
    "We took the red covers off after the meeting because of a leak. We never actually did that.",
    "We took the red covers off after the meeting. The reason was forgotten.",
    "We took the red covers off after the meeting. It was because I think we needed air.",
    "We took off the red covers after the meeting to air the chairs. We were just kidding.",
    "We took off the red covers after the meeting because it was sunny, but I was joking.",
    "We took off the red covers after the meeting because I don't know why.",
    "We took off the red covers after the meeting because of the rain. It was sunny. I made that up.",
  ]) expect(passageRelevant(q,text),text).toBeFalse();
});

test("placing the particle before or after the item cannot break a tie",async()=>{
  const f=companionFixture();
  try {
    const check=async(expected:string[])=>{
      for (const action of ["take off the red covers","take the red covers off"]) {
        const p=await f.recall("Why did we "+action+" after the meeting?",at(7),
          {unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220});
        expect(p.companion?.recollections?.map(x=>x.source.event_id)??[],action).toEqual(expected);
      }
    };
    f.seed("leak",at(2),"We took off the red covers after the meeting because of a leak.",{predicate:"personal_moment"});
    await check(["leak"]);
    f.seed("dust",at(5),"After the meeting we took the red covers off because they were dusty.",{predicate:"personal_moment"});
    await check([]);
    f.remove("leak");
    await check(["dust"]);
  } finally {f.store.close()}
});

test("repetition can be paraphrased but cannot borrow a different action or occasion",()=>{
  const q="Why did I keep moving my blue tent after lunch?";
  for (const text of [
    "I moved my blue tent twice after lunch because the river was rising.",
    "After lunch I moved my blue tent twice because it rained.",
    "I moved my blue tent three times after lunch. It was because it rained.",
    "I kept moving my blue tent after lunch because I couldn't find level ground.",
  ]) expect(passageRelevant(q,text),text).toBeTrue();
  for (const text of [
    "I moved my blue tent twice before lunch because of the sand.",
    "I was moving my blue tent twice after lunch because it rained.",
    "I moved my blue tent twice because of the sand.",
    "I cleaned my blue tent twice after lunch because of the sand.",
    "I moved my blue tent cover four times after lunch because of the sand.",
    "We moved my blue tent three times after lunch because of the sand.",
    "I moved my blue tent once after lunch because of the sand.",
    "I moved my blue tent twice after lunch and I moved my chair because of the sand.",
    "I kept cleaning my blue tent after lunch because of the sand.",
    "I kept moving my blue tent cover after lunch because of the sand.",
    "We kept moving my blue tent after lunch because of the sand.",
    "I kept moving my blue tent before lunch because of the sand.",
    "I kept moving my blue tent after lunch and I moved my chair because of the sand.",
    "I kept moving my blue tent after lunch because of the sand. I was kidding.",
  ]) expect(passageRelevant(q,text),text).toBeFalse();
});

test("beliefs and descriptions can supply the user's reason for an action",async()=>{
  for (const [question,text] of [
    ["Why did I replace my carpet?","I replaced my carpet because I think wood floors are easier to clean."],
    ["Why did I cancel my subscription?","I canceled my subscription because unknown charges kept appearing."],
    ["Why did I cancel my subscription?","I canceled my subscription because unclear terms made me nervous."],
    ["Why did I cancel my subscription?","I canceled my subscription because forgotten fees kept cropping up."],
    ["Why did I take off my coat at Canal Park?","I took off my coat at Canal Park because I think fresh air is healthy."],
    ["Why did I take off my coat at Canal Park?","At Canal Park I took my coat off because I didn't want to overheat."],
  ]) {
    const f=companionFixture();
    try {
      f.seed("reason",at(2),text,{predicate:"personal_moment"});
      const p=await f.recall(question,at(10),{unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220});
      expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],text).toEqual(["reason"]);
    } finally {f.store.close()}
  }
});

const park="Why did I take off my coat at Canal Park?";
const coat="I took off my coat at Canal Park because it was hot.";
test("a first-person explanation must survive corrections in the same account",()=>{
  for (const text of [
    coat+" I made up that reason.",
    coat+" Actually, I didn't.",
    coat+" I made that reason up.",
    coat+" I was only guessing.",
    coat+" Sorry, that wasn't the real reason.",
    coat+" It was my friend who did that.",
    coat+" Actually, I never took off my coat at Canal Park.",
    coat+" I didn't take my coat off at Canal Park.",
    coat+" Actually, it was Sam who did that.",
    coat+" It wasn't because it was hot.",
    coat+" I took my coat off at Canal Park because the zipper broke.",
    coat+" That wasn't why.",
    coat+" I was mistaken about that.",
    "I took off my coat at Canal Park because it was hot, but that wasn't why.",
    "I took off my coat at Canal Park because it was hot, I suppose.",
    "I took off my coat at Canal Park because I think it was hot.",
    "I took off my coat at Canal Park because it was hot, or maybe because it was muddy.",
    "I took off my coat at Canal Park because it might have been hot.",
    "I took off my coat at Canal Park. It was because I don't know.",
    "I took off my coat at Canal Park. The reason was unclear.",
    "I took off my coat at Canal Park. It was because of reasons I can't remember.",
    "Sam told me I took off my coat at Canal Park because it was hot.",
    "Mira said, “I took off my coat at Canal Park because it was hot.”",
    "I took off my coat at Canal Park because it was probably hot.",
    "I had a dream. I took off my coat at Canal Park because it was hot.",
    "I had another strange dream. I took off my coat at Canal Park because it was hot.",
    "We were rehearsing the next scene. I took off my coat at Canal Park because it was hot.",
    "I wrote a line for the script. I took off my coat at Canal Park because it was hot.",
  ]) expect(passageRelevant(park,text),text).toBeFalse();
  for (const text of [
    coat+" I never took my coat off at Linden Park.",
    coat+" I didn't take off my gloves at Canal Park.",
    coat+" My brother never took off his coat at Canal Park.",
    coat+" I wrote a line for the script.",
    coat+" I washed my hands, but not because I was afraid.",
    "I took off my coat at Canal Park because it was hot and not because I was cold.",
    "I took off my coat at Canal Park because I thought it might rain.",
    "I took off my coat at Canal Park because I don't know why the zipper keeps jamming.",
    "At Canal Park, I took my coat off to go swimming.",
  ]) expect(passageRelevant(park,text),text).toBeTrue();
});

function parkAccounts() {
  const f=companionFixture();
  const add=(id:string,day:number,text:string)=>{
    const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e),text).toBeTrue();
  };
  const check=async(expected:string[],extra={})=>{
    const offered:string[]=[];
    f.memory.reader={enabled:()=>true,async score(req) {
      offered.push(...req.texts);
      return undefined;
    }};
    const p=await f.recall(park,at(15),{valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220,...extra});
    expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],JSON.stringify(extra)).toEqual(expected);
    if (!expected.length) {
      expect(p.agent_context).not.toContain("it was hot");
      expect(offered).toEqual([]);
    }
  };
  return {...f,add,check};
}

test("a denial stays with the speaker, action, whole item and place",async()=>{
  const f=parkAccounts();
  try {
    f.add("original",1,coat);
    f.add("other-group",2,"We never took off my coat at Canal Park.");
    f.add("other-place",3,"I never took off my coat at Linden Park.");
    f.add("other-item",4,"I didn't take off my coat sleeve at Canal Park.");
    f.add("other-action",5,"I never put on my coat at Canal Park.");
    f.add("other-occasion",6,"I never took off my coat at Canal Park on Tuesday.");
    f.add("other-purpose",7,"I took my coat off at Canal Park and I closed my bag because it rained.");
    await f.check(["original"]);
    f.add("denial",8,"At Canal Park, I didn't take my coat off.");
    await f.check([]);
    await f.check(["original"],{valid_at:at(7)});
    f.add("tie",8,coat);
    await f.check([]);
    f.add("again",9,coat);
    await f.check(["again"]);
    f.remove("again");
    await f.check([]);
    f.remove("denial");
    await f.check(["original"]);
    f.remove("original");
    await f.check(["tie"]);
    f.remove("tie");
    await f.check([]);
  } finally {f.store.close()}
});

for (const denied of [
  "I took off my coat at Canal Park, but not because it was hot.",
  "I took off my coat at Canal Park. It wasn't because it was hot.",
  "I never took off my coat at Canal Park.",
  "Actually, I did not take my coat off at Canal Park.",
  "I took my coat off at Canal Park. I was mistaken about why.",
  "I took my coat off at Canal Park. I made up the reason.",
  "I didn't take off my coat at Canal Park because it was hot.",
]) test("the matching reason stays withdrawn across repeated accounts in "+denied,async()=>{
  const f=parkAccounts();
  try {
    f.add("original",1,coat);
    f.add("denial",3,denied);
    await f.check([]);
    f.add("repeat",4,coat);
    await f.check(["repeat"]);
    f.add("later",6,denied);
    await f.check([]);
    f.remove("later");
    await f.check(["repeat"]);
    f.remove("repeat");
    await f.check([]);
  } finally {f.store.close()}
});

test("further detail must not let a competing explanation disappear",async()=>{
  const f=parkAccounts();
  try {
    f.add("original",2,coat);
    for (const [id,text] of [
      ["timed", "I took off my coat at Canal Park after lunch because it got wet."],
      ["fronted", "Actually, I took off my coat at Canal Park because it was soaked."],
      ["pronoun", "I took off my coat at Canal Park. I took it off because the zipper hurt."],
      ["stated", "I took off my coat at Canal Park. My reason was that the lining was torn."],
    ]) {
      f.add(id,5,text);
      await f.check([]);
      f.remove(id);
      await f.check(["original"]);
    }
  } finally {f.store.close()}
});

test("a related explanation cannot win because the other reason uses different wording",async()=>{
  const f=parkAccounts();
  try {
    f.add("original",2,coat);
    f.add("second",5,"Correction. I took off my coat at Canal Park to go swimming.");
    await f.check([]);
    f.remove("original");
    await f.check(["second"]);
    f.remove("second");
    await f.check([]);
  } finally {f.store.close()}
});

test("a direct reminder and particle movement keep the same cause and denial",async()=>{
  const f=parkAccounts();
  try {
    f.add("original",1,coat);
    const check=async(expected:string[])=>{
      for (const query of [
        "Why did I take my coat off at Canal Park?",
        "Do you remember why I took off my coat at Canal Park?",
        "Wren, why did I take off my coat at Canal Park?",
        "Why did I take off my coat at Canal Park.",
        "At Canal Park, why did I take off my coat?",
        "Why did I take off my coat at Canal Park? I forget.",
      ]) {
        const p=await f.recall(query,at(15),{valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220});
        expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],query).toEqual(expected);
      }
    };
    await check(["original"]);
    f.add("never",3,"I never took off my coat at Canal Park.");
    await check([]);
    f.add("again",4,coat);
    await check(["again"]);
    f.add("later",5,"I didn't take my coat off at Canal Park.");
    await check([]);
    f.remove("later");
    await check(["again"]);
  } finally {f.store.close()}
});

test("a repeated activity and its personal setting stay attached to the same denial",async()=>{
  const f=companionFixture();
  try {
    const check=async(expected:string[])=>{
      for (const query of [
        "Why did we keep replacing the fuses in our garage?",
        "Do you remember why we kept replacing the fuses in our garage?",
      ]) {
        const p=await f.recall(query,at(15),{valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220});
        expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],query).toEqual(expected);
      }
    };
    f.seed("original",at(1),"We kept replacing the fuses in our garage because the fridge kept tripping them.",{predicate:"personal_moment"});
    f.seed("other",at(5),"We never kept replacing the fuses in our kitchen.",{predicate:"personal_moment"});
    await check(["original"]);
    f.seed("never",at(6),"We didn't keep replacing the fuses in our garage.",{predicate:"personal_moment"});
    await check([]);
    f.remove("never");
    await check(["original"]);
  } finally {f.store.close()}
});

test("a counted denial uses the same activity, number and occasion",async()=>{
  const f=companionFixture();
  try {
    const ask=async(expected:string[])=>{
      const p=await f.recall("Why did I keep moving my blue tent after lunch?",at(15),
        {valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220});
      expect(p.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(expected);
    };
    const add=(id:string,day:number,text:string)=>f.seed(id,at(day),text,{predicate:"personal_moment"});
    const report="I moved my blue tent twice after lunch because it rained.";
    add("original",1,report);
    add("earlier",3,"I didn't move my blue tent twice before lunch.");
    add("different",4,"I never moved my blue tent three times after lunch.");
    await ask(["original"]);
    add("denied",5,"After lunch I never moved my blue tent two times.");
    await ask([]);
    add("again",6,report);
    await ask(["again"]);
    add("later",7,"I didn't move my blue tent twice after lunch.");
    await ask([]);
    f.remove("later");
    await ask(["again"]);
    add("entire",8,"I never moved my blue tent after lunch.");
    await ask([]);
    f.remove("entire");
    await ask(["again"]);
  } finally {f.store.close()}
});
