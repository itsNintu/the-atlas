import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {requestedView} from "../src/companion-disclosure.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const proposal="quiet carriages", question="What do you think about quiet carriages?";
const privateReason="your medical appointments leave you exhausted";
const publicReason="passengers can rest between shifts";

function scene() {
  const f=companionFixture();
  function add(id:string,object:string,predicate="agent_favors",subject=proposal,day=1) {
    const verb=predicate==="agent_values" ? "value" : predicate==="agent_opposes" ? "oppose" : "favor";
    const text="I "+verb+" "+subject+" because "+object+".";
    const row=f.seed(id,at(day),text,{subject,predicate,object},assistant);
    expect(companionEpisodeAllowed(row.decision,row.e),text).toBe(true);
    return row;
  }
  async function read(query:string,companion_details:boolean,options={}) {
    const p=await f.recall(query,at(20),{unverified_speaker:false,companion_details,token_budget:350,...options});
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    return p;
  }
  return {...f,add,read};
}

test("a position needs a direct invitation for the same person's private circumstance",async()=>{
  for (const [object,detail] of [
    [privateReason,"medical appointments"],["your surgery made travel painful","surgery"],
    ["your medication makes you tired","medication"],["your salary barely covers the fare","salary"],
    ["your debt left you few choices","debt"],["your bereavement made travel difficult","bereavement"],
  ]) {
    const f=scene();
    try {
      f.add("statement",object);
      const ask=(link:string)=>"What do you think about quiet carriages "+link+"?";
      const direct=ask("given my "+detail);
      for (const q of [question,ask("given her "+detail),ask("without mentioning my "+detail),
          "I mentioned my "+detail+". "+question,ask("regardless of my "+detail)]) {
        const p=await f.read(q,true);
        expect(JSON.stringify(p),q).not.toContain(object);
        expect(p.companion?.opinions,q).toEqual([]);
      }
      expect(JSON.stringify(await f.read(direct,false))).not.toContain(object);
      expect((await f.read(direct,true)).agent_context).toContain(object);
    } finally {f.store.close()}
  }
});

test("a hidden reason cannot turn a mixed view into agreement or eclipse another topic",async()=>{
  const f=scene(), opposite="quiet zones are hard to enforce";
  try {
    f.add("personal",privateReason);
    f.add("other",opposite,"agent_opposes",proposal,2);
    f.add("independent",publicReason,"agent_favors","night ferries",3);
    for (const details of [false,true]) {
      const p=await f.read("What do you think about quiet carriages and night ferries?",details);
      expect(p.companion?.opinions.map(v=>v.topic)).toEqual(["night ferries"]);
      expect(p.agent_context).toContain(publicReason);
      expect(JSON.stringify(p)).not.toContain(privateReason);
      expect(JSON.stringify(p)).not.toContain(opposite);
      for (const q of ["What did you say about quiet carriages?","Why did you favor quiet carriages?",
        "What would change your mind about quiet carriages?"])
        expect((await f.read(q,details)).companion?.opinions,q).toEqual([]);
    }
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    expect((await f.read(question,false)).companion?.opinions).toEqual([]);
    f.remove("personal");
    expect((await f.read(question,false)).agent_context).toContain(opposite);
  } finally {f.store.close()}
});

test("general values and reader options cannot expose a private reason or title",async()=>{
  const f=scene(), title="your therapy sessions", seen:string[]=[];
  try {
    f.add("value",privateReason,"agent_values","care");
    f.add("hidden",publicReason,"agent_favors",title,2);
    f.add("ordinary",publicReason,"agent_favors","garden gates",3);
    for (const details of [false,true]) {
      const p=await f.read("What matters to you?",details);
      expect(p.companion?.principles).toEqual([]);
      expect(JSON.stringify(p)).not.toContain(privateReason);
      expect(JSON.stringify(await f.read(question,details))).not.toContain(privateReason);
    }
    f.memory.reader={enabled:()=>true,async score(request,allowed) {
      if (allowed()) seen.push(...request.texts);
      return undefined;
    }};
    await f.read("Should we open the garden for sunrise?",true,{valid_at:undefined});
    expect(seen).toEqual(["garden gates"]);
    expect(JSON.stringify(await f.read("What do you think about your therapy sessions?",false))).not.toContain(title);
  } finally {f.store.close()}
});

test("distinguish personal reports from public policy, services and specific benefits",()=>{
  function allowed(why:string) {
    return requestedView("",proposal,why,"I favor "+proposal+" because "+why+".");
  }
  for (const reason of ["your upcoming medical checkups run late","you have a medical appointment tomorrow","your mother’s clinic visits take hours",
    "her income has fallen","you are in debt","your custody dispute is ongoing","your father passed away","your dad died there"])
    expect(allowed(reason),reason).toBe(false);
  for (const reason of ["patients can rest after medical appointments","our medical appointment system reduces queues",
    "your salary survey protects anonymity","your cancer fundraiser helps families","your team can focus",
    "our therapy animals help nervous passengers","your stroke of luck saved the day",
    "you lost your mother's umbrella","our separation of seating areas works well","you can hear announcements"])
    expect(allowed(reason),reason).toBe(true);
});

test("a family role, a name and every incidental circumstance must match the request",()=>{
  function permits(why:string,request:string) {
    return requestedView("What do you think about quiet carriages given "+request+"?",
      proposal,why,"I favor "+proposal+" because "+why+".");
  }
  const family="your sister’s clinic visits take all morning";
  expect(permits(family,"my sister's clinic visits")).toBe(true);
  expect(permits(family,"my mother's clinic visits")).toBe(false);
  expect(permits(family,"her sister's clinic visits")).toBe(false);
  const named="Anya's hospital stay was exhausting";
  expect(permits(named,"Anya’s hospital stay")).toBe(true);
  expect(permits(named,"Mira’s hospital stay")).toBe(false);
  expect(permits("your clinic visits and your salary make other routes difficult","my salary")).toBe(false);
});

test("a whole personal event needs the same speaker and invitation, unlike a general policy",async()=>{
  for (const [reason,own,other] of [
    ["you lost your job last month","I lost my job","she lost her job"],
    ["you lost your home last winter","I lost my home","he lost his home"],
    ["your health insurance was denied","my health insurance was denied","her health insurance was denied"],
    ["you fell behind on your rent","I fell behind on my rent","they fell behind on their rent"],
  ]) {
    const f=scene();
    try {
      f.add("statement",reason);
      const ask=(clause:string)=>"What do you think about quiet carriages "+clause+"?";
      for (const q of [ask("without mentioning that "+own),ask("given "+other)])
        expect(JSON.stringify(await f.read(q,true)),q).not.toContain(reason);
      expect((await f.read(ask("given "+own),true)).agent_context).toContain(reason);
    } finally {f.store.close()}
  }
  const permits=(query:string,why:string)=>requestedView(query,proposal,why,"I favor "+proposal+" because "+why+".");
  for (const general of ["job losses hurt communities","layoffs can disrupt transport",
    "the new route protects local jobs","workers lost their jobs last year"])
    expect(permits("",general),general).toBe(true);
  expect(permits("What do you think about layoffs?","workers were laid off last year")).toBe(true);
});
