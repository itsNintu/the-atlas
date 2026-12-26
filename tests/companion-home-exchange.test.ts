import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {companionFixture,at} from "./companion-fixture.ts";

const books="Which books did I give Sol at the June exchange, and which came home with me?";
const both="What did I give Sol at the June exchange, and what did I get in return?";
const day="I went to the June book exchange and sat beside a man called Sol.";
const swap=day+" I traded my two atlases for his book of maps.";
const explicit="I gave Sol my picture books at the June exchange. I brought home three books about France.";
const toHome="What did I bring home to Pine Place?";
const fromHome="What did I bring home from Pine Place?";
const owner={valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220};

// Observe the comparison boundary without supplying any reader scores.
function fixture() {
  const f=companionFixture();
  const seen:string[]=[];
  f.memory.reader={enabled:()=>true,async score(request,allowed) {
    if (allowed()) seen.push(...request.texts);
    return undefined;
  }};
  function seed(id:string,source:string,day=2) {
    const {decision,e}=f.seed(id,at(day),source,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e),source).toBe(true);
  }
  async function read(query:string,want:string[],options={}) {
    seen.length=0;
    const p=await f.recall(query,at(16),{...owner,...options});
    expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],query).toEqual(want);
    expect(p.memories).toEqual([]);
    expect(seen,query).toEqual([]);
    return p.agent_context;
  }
  return {...f,read,seed};
}

test("a single exchange must identify the speaker, the counterparty, the occasion and both items",async()=>{
  const f=fixture();
  try {
    for (const [i,text] of [
      day+" I traded my cookbooks for Lee's puzzle books.",
      day+" Sol traded his books for a girl's maps.",
      day+" I thought about trading my two atlases for his book of maps.",
      day+" I traded my two atlases for something of his.",
      "I sat between Sol and Ben at the June book exchange. I traded my picture books for his maps.",
      "I gave Sol a book about gardens at the June exchange. Sol took it home.",
      "I attended the June book exchange with Sol. I brought home a bottle of milk.",
      "Sol gave me a bag of books at the June exchange. I left my old books at home.",
      "At the July book exchange, I traded my cookbooks for Sol's puzzle books.",
      "I gave Sol my picture books at the June exchange. My friend brought home a book of stories.",
      "I gave Sol my picture books at the June exchange. I brought home the maps from a July fair.",
    ].entries()) f.seed("other"+i,text);
    for (const q of [books,both]) await f.read(q,[]);
    f.seed("swap",swap,4);
    for (const q of [books,both]) expect(await f.read(q,["swap"])).toContain("atlases");
    for (const extra of [{withhold_history:true},{unverified_speaker:true,thread_id:"guest",conversation_scope:"thread"},{companion_details:false}])
      expect(await f.read(books,[],extra)??"").not.toContain("atlases");
    f.seed("given",explicit,5);
    await f.read(books,[]);
    f.remove("swap");
    expect(await f.read(books,["given"])).toContain("about France");
    f.remove("given");
    await f.read(books,[]);
  } finally {f.store.close()}
});

test("a direct trade can use a possessive name or a separately reported return",()=>{
  for (const text of [
    "At the June book exchange, I traded my cookbooks for Sol's puzzle books.",
    "At the June exchange I gave Sol my picture books and I brought home a cookbook.",
    "I gave my picture books to Sol at the June exchange. I brought a cookbook home."
  ]) expect(passageRelevant(books,text),text).toBe(true);
  for (const text of [
    "At the June book exchange, I traded my cookbooks for Sal's puzzle books.",
    "At the June exchange I gave Sol my picture books and I left empty-handed.",
    "I was at the June exchange with Sol. I traded my pictures for her maps.",
    "I gave Sol my picture books at the June exchange. I almost brought a cookbook home.",
    "I gave Sol my picture books at the June exchange. I brought them home.",
    "I gave Sol my picture books at the June exchange. I brought a cookbook home. I made that up.",
  ]) expect(passageRelevant(books,text),text).toBe(false);
});

test("arriving home, carrying an item home, and leaving from that place are different events",async()=>{
  const f=fixture();
  try {
    for (const [i,text] of [
      "I spent the evening at Pine Place with Lea. I made tea when she got home.",
      "I saw Bo at Pine Place. He brought a pencil home.",
      "I asked Bo what he brought home to Pine Place. He wouldn't tell me.",
      "I nearly brought a dog home to Pine Place.",
      "I brought home something from Pine Place.",
      "I brought home a music stand from Pine Street. I left my bike at Pine Place."
    ].entries()) f.seed("decoy"+i,text);
    await f.read(toHome,[]);
    await f.read(fromHome,[]);
    f.seed("to","I brought a jar of plums home to Pine Place.",6);
    f.seed("from","I brought home a spare desk from Pine Place.",8);
    await f.read(toHome,["to"]);
    await f.read(fromHome,["from"]);
    f.remove("from");
    await f.read(fromHome,[]);
    await f.read(toHome,["to"]);
    f.remove("to");
    await f.read(toHome,[]);
  } finally {f.store.close()}
});

test("coming back with a purchase does not establish what another person gave in return",async()=>{
  const f=fixture();
  try {
    const excursion="What did I bring home from the June exchange?";
    const account="I gave Sol my notebooks at the June exchange. I brought home a bunch of flowers.";
    f.seed("outing",account);
    await f.read(excursion,["outing"]);
    await f.read(both,[]);
    f.seed("exchange","I gave my old map to Sol at the June exchange. Sol gave me a compass in return.",4);
    await f.read(both,["exchange"]);
    f.remove("exchange");
    await f.read(both,[]);
    expect(passageRelevant(excursion,"I saw Sol at the June exchange. She brought home some flowers.")).toBe(false);
    expect(passageRelevant(excursion,"I was at the June exchange. I brought home a rose from the market.")).toBe(false);
  } finally {f.store.close()}
});
