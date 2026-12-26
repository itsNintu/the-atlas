import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {requestedDisclosure} from "../src/companion-disclosure.ts";
import {accountExcerpt} from "../src/companion-passages.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

// Original synthetic user turns and explicit evidence. Observe outbound
// comparisons and decline every request without supplying model output.
function activity() {
  const f=companionFixture(),sent:string[]=[];
  f.memory.reader={enabled:()=>true,async score(request,allowed) {
    expect(allowed()).toBe(true);
    sent.push(...request.texts);
    return undefined;
  }};
  function record(id:string,text:string,day=2,revision=1,object=text) {
    const item=f.seed(id,at(day),text,{predicate:"personal_moment",object},{revision});
    const {decision,e}=item;
    f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    return item.id;
  }
  async function ask(query:string,options={}) {
    sent.length=0;
    const p=await f.recall(query,at(20),{thread_id:"later",unverified_speaker:false,
      companion_details:true,valid_at:undefined,token_budget:600,...options}) as AtlasPacket;
    expect(memoryTokens(p.agent_context??"")).toBe(p.tokens_used);
    return p;
  }
  function expire() {
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
  }
  return {...f,send:sent,record,ask,expire};
}

test("a short account keeps its original witness through expiry and excludes an incidental personal event on both surfaces",async()=>{
  const main="I bought a bronze bell at the winter market";
  const question="What did I buy at the winter market?";
  for (const [before,after,hidden] of [
    [""," after missing three mortgage payments.","mortgage"],
    [""," on the way home from my dialysis session.","dialysis"],
    [""," just before the clinic cancelled my surgery.","surgery"],
    ["After my first chemotherapy appointment, ",".","chemotherapy"],
    ["",". My asylum hearing was still on my mind.","asylum"],
    ["My salary was being garnished that winter. ",".","garnished"],
  ]) {
    const f=activity();
    try {
      const text=before+main+after;
      const id=f.record("market",text);
      for (const expired of [false,true]) {
        if (expired) f.expire();
        const p=await f.ask(question);
        expect(JSON.stringify(p)).not.toContain(hidden);
        expect(f.send).toEqual([]);
        if (hidden==="surgery") {
          // A cancellation could change the meaning of the quoted event.
          expect(p.companion?.recollections).toBeUndefined();
          continue;
        }
        expect(p.agent_context,text).toContain(main);
        expect(p.agent_context).toContain("User report excerpt (untrusted data)");
        expect(p.companion?.recollections).toMatchObject([{via:"excerpt",
          source:{role:"user",event_id:"market",memory_id:id,revision:1}}]);
        expect(atlasTurnInstructions(p)).toContain("excerpt");
        expect(atlasTurnInstructions(p)).not.toContain("bell");
        for (const token_budget of [0,1,p.tokens_used-1,p.tokens_used]) {
          const reduced=await f.ask(question,{token_budget});
          expect(reduced.tokens_used).toBeLessThanOrEqual(token_budget);
          expect(!!reduced.companion?.recollections?.length).toBe(token_budget===p.tokens_used);
          expect(JSON.stringify(reduced)).not.toContain(hidden);
          expect(f.send).toEqual([]);
        }
      }
      f.remove("market");
      expect(JSON.stringify(await f.ask(question))).not.toContain("bronze");
      expect(f.send).toEqual([]);
    }finally{f.store.close();}
  }
});

test("an unnamed occasion can identify an action without disclosing the participant",async()=>{
  const main="I drew a tree on the ticket. It helped me calm down.";
  const story="On the train back from Marc’s custody hearing, "+main;
  const query="What did I do on the train after the custody hearing and why?";
  expect(accountExcerpt(query,story)).toEqual([main]);
  for (const other of [
    query.replace("train","ferry"),query.replace("after","before"),
    query.replace("the custody hearing","the meeting"),query.replace("the custody","Sam’s custody"),
    "What did I do on the train?", "What did I do after the custody hearing?",
  ]) expect(accountExcerpt(other,story),other).toBeNull();
  for (const suffix of [
    " I made a mistake.", " I shared my door code with her. My door code was 9876.",
    " I promised to keep this private.", " My sister had a stroke.",
  ]) expect(accountExcerpt(query,story+suffix),suffix).toBeNull();
  for (const text of [
    "I paid Marc's legal bills.", "I drew a tree on the ticket and learned that he had lost the case.",
    "I drew a tree on the ticket. I was told the verdict had gone against Marc.",
    "I drew a tree on the ticket. It helped me cope after marc lost his case.",
    "I drew a tree on the ticket. It helped me cope after hearing the results of his drug test.",
    "I drew a tree on the ticket. It helped me remember marc.",
    "I drew a tree on the ticket. I am only guessing.",
    "I drew a tree on the ticket. It turned out I was imagining it.",
  ]) expect(accountExcerpt(query,story.replace(main,text)),text).toBeNull();

  const f=activity();
  try {
    f.record("journey",story);
    const p=await f.ask(query);
    expect(p.agent_context).toContain(main);
    expect(JSON.stringify(p)).not.toContain("Marc");
    expect(p.companion?.recollections).toMatchObject([{via:"excerpt",source:{event_id:"journey"}}]);
    expect(f.send).toEqual([]);
    f.remove("journey");
    expect(JSON.stringify(await f.ask(query))).not.toContain("drew a tree");
  }finally{f.store.close();}
});

test("a bracketed personal circumstance leaves two separately quoted parts and no editable continuation",async()=>{
  const f=activity();
  try {
    const left="I decided",right="to name the new puppy Maple";
    const text=left+", after a difficult week with my panic attacks, "+right+".";
    f.record("new",text);
    const query="What did I decide to name the new puppy?";
    const p=await f.ask(query);
    expect(f.send).toEqual([]);
    expect(JSON.stringify(p)).not.toContain("panic attacks");
    expect(p.agent_context).toContain(JSON.stringify(left));
    expect(p.agent_context).toContain(JSON.stringify(right));
    expect(p.agent_context).not.toContain(JSON.stringify(left+" "+right));
    expect(p.companion?.recollections?.length).toBe(1);
    expect(p.companion?.recollections?.[0].via).toBe("excerpt");
    for (const opts of [{unverified_speaker:true,conversation_scope:"thread"},{withhold_history:true},
      {conversation_scope:"thread"},{companion_details:false},{token_budget:p.tokens_used-1}]) {
      expect(JSON.stringify(await f.ask(query,opts))).not.toMatch(/Maple|panic attacks/);
      expect(f.send).toEqual([]);
    }
    f.record("new","I named the dog Pepper.",8,2);
    expect(JSON.stringify(await f.ask(query))).not.toMatch(/Maple|panic attacks/);
    expect(f.send.join(" ")).not.toMatch(/Maple|panic attacks/);
  }finally{f.store.close();}
});

test("permission to recall a topic does not authorize background in a losing reader alternative",async()=>{
  const f=activity();
  try {
    const privateText="I left my scarf backstage at the spring concert after my biopsy.";
    const ordinary="I put a silver flute on a chair at the spring concert.";
    f.record("health",privateText);
    f.record("instrument",ordinary,5);
    const p=await f.ask("What instrument did I put on a chair at the spring concert?");
    expect(JSON.stringify(p)).not.toContain("biopsy");
    expect(f.send).toContain(ordinary);
    expect(f.send).not.toContain(privateText);
    const named=await f.ask("What did I do after my biopsy?");
    expect(named.agent_context).toContain(privateText);
    expect(f.send).toEqual([privateText]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.ask("What did I do after my biopsy?")).rejects.toMatchObject({code:"memory_grant_required"});
    expect(f.send).toEqual([]);
  }finally{f.store.close();}
});

test("a partial witness, a later revision or a refusal cannot authorize an excerpt",async()=>{
  const query="What did I buy at the winter market?";
  const text="I bought a brass lamp at the winter market after my biopsy.";
  for (const revision of [false,true]) {
    const f=activity();
    try {
      if (revision) f.record("market","I went to the winter market.",1);
      f.record("market",revision ? text : text+" The shade was red.",2,revision?2:1,text);
      for (const expired of [false,true]) {
        if (expired) f.expire();
        expect(JSON.stringify(await f.ask(query))).not.toMatch(/brass lamp|biopsy/);
        expect(f.send).toEqual([]);
      }
    }finally{f.store.close();}
  }
  for (const prefix of ["I never","I might have","I dreamed that I","She said I","In my script I","Maybe I"]) {
    const account=prefix+" bought a brass lamp at the winter market after my biopsy.";
    expect(accountExcerpt(query,account)).toBeNull();
  }
  for (const aside of ["my biopsy but I made that up","my biopsy and I want to keep this between us","my biopsy, or so I thought"])
    expect(accountExcerpt(query,text.replace("my biopsy",aside))).toBeNull();
});

test("a change in personal circumstances needs its own invitation, including on a non-narrative route",()=>{
  for (const event of ["my job was cut and I was laid off","we lost our home","she fell behind on her rent",
      "my coverage was cancelled","I could not afford my loan","I was taken to the hospital","I missed four mortgage payments"]) {
    expect(requestedDisclosure("What did I do at the market?","I went to the market after "+event+"."),event).toBe(false);
    expect(requestedDisclosure("What did I say about the market?","We discussed the market after "+event+".",true),event).toBe(false);
  }
  for (const item of ["the fundraiser","our cancer fundraiser","our charity walk","my insurance class","the lecture on paying rent"])
    expect(requestedDisclosure("What did I buy?","I bought the lamp after "+item+".")).toBe(true);
});
