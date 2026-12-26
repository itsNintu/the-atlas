import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {personalInquiry} from "../src/companion-inquiry.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const pests="What did we buy to keep the mice out?";
const replace="What did I buy to replace my cracked mug?";
const reminder="Can you remind me what we bought for our garden shed?";
const first="What was my first purchase in Oslo?";
const bid="At the school auction, what did we win with our bid?";
const purchases=[
  [pests,"We paid twelve euros for a box of steel wool to keep the mice out of our pantry.",
    "We bought one thing to keep the mice out.","We bought a sticky trap to keep the ants out.",
    "We bought sealing tape to keep the mice out."],
  [replace,"I replaced my cracked mug with a stoneware cup I bought online.",
    "I bought a replacement for my cracked mug.","I bought a bowl to replace my cracked plate.",
    "I bought a travel cup to replace my cracked mug."],
  [reminder,"We splurged on a pair of folding stools for our garden shed. They were half price.",
    "We made a purchase for our garden shed.","We bought a shovel for our community garden.",
    "We bought some shelves for our garden shed."],
  [first,"A hand-drawn map was the very first thing I bought in Oslo, before I had even found my hostel.",
    "I made my first purchase in Oslo on Tuesday.","My first purchase in Bergen was a rain hat.",
    "My first purchase in Oslo was a paper lantern."],
  [bid,"We had the winning bid on a cooking lesson for two at the school auction and paid for it before we left.",
    "We won a single lot at the school auction.","I saw our neighbors win a boat ride at the school auction.",
    "We won the bidding on a bicycle at the school auction."],
] as const;

for(const [index,[query,direct,partial,other,also]] of purchases.entries()) {
  test("verify the complete sale against the question — "+query,()=>{
    for(const ordinary of [false,true]) {
      for(const text of [direct,also]) expect(passageRelevant(query,text,ordinary),text).toBe(true);
      for(const text of [partial,other,direct+" I made that up.",also+" Correction, it was a gift."])
        expect(passageRelevant(query,text,ordinary),text).toBe(false);
    }
  });

  test("withhold unnamed, competing and withdrawn purchases — "+query,async()=>{
    for(const reader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("purpose-"+index,async({add,ask,forget})=>{
        await add("partial",1,partial,{predicate:"personal_moment"});
        await add("other",2,other,{predicate:"personal_moment"});
        await ask("controls",query,"Unknown.");
        await add("direct",3,direct,{predicate:"personal_moment"});
        await ask("supported",query,"The stated item.");
        await add("also",4,also,{predicate:"personal_moment"});
        await ask("ambiguous",query,"Two purchases match.");
        await forget("direct");
        await ask("remaining",query,"The second purchase.");
        await forget("also");
        await ask("removed",query,"Unknown.");
      },false,undefined,reader ? {
        enabled:()=>true,async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===direct || t===also ? 10 : 90);
        },
      } : undefined);
      for(const row of rows) {
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="supported"?["direct"]:row.label==="remaining"?["also"]:[]);
        expect(row.agent_context).not.toContain(partial);
        expect(row.agent_context).not.toContain(other);
        if (row.label!=="supported") expect(row.agent_context).not.toContain(direct);
      }
      expect(offered).not.toContain(partial);
      expect(offered).not.toContain(other);
    }
  });
}

function check(query:string,yes:string[],no:string[]) {
  for(const text of yes) expect(passageRelevant(query,text),text).toBe(true);
  for(const text of no) expect(passageRelevant(query,text),text).toBe(false);
}

test("a purpose must belong to this buyer's completed purchase of a named item",()=>{
  check(replace,[
    "To replace my cracked mug, I paid for a copper cup.",
    "I replaced my cracked mug with a clay cup that I purchased.",
  ],[
    "I replaced my cracked mug with a cup.","I replaced my cracked mug with a cup my father bought online.",
    "I replaced my cracked plate with a cup I bought online.","I bought a new one to replace my cracked mug.",
    "I bought a travel cup to replace my cracked mug rack.","I bought something to replace my cracked mug.",
    "I bought a glass and borrowed a travel cup to replace my cracked mug.",
    "I bought milk. I wanted to replace my cracked mug.","I nearly bought a glass to replace my cracked mug.",
    "I had to buy a glass to replace my cracked mug.","We bought a glass to replace my cracked mug.",
    "I heard I bought a glass to replace my cracked mug.","I bought a glass to replace her cracked mug.",
    "I bought a glass to replace my cracked mug. I was mistaken.",
    "I bought it yesterday to replace my cracked mug.","I bought the same one again to replace my cracked mug.",
    "I paid zero dollars for a cup to replace my cracked mug.",
    "I bought a glass to replace my cracked mug. My card transaction failed.",
    "I bought a glass to replace my cracked mug. That was only a plan.",
    "I bought a glass to replace my cracked mug. I bought a cup to replace my cracked mug.",
  ]);
  check("What did we buy to repair the bike?",["We purchased a new chain to repair the bike."],[
    "We bought a helmet after we tried to repair the bike.","We bought a new chain to repair the bike rack.",
    "We fixed the bike with a wrench.","We bought a new chain for a friend to repair the bike.",
  ]);
  check(pests,["We bought a roll of mesh to keep the mice out."],[
    "We bought a roll of mesh to keep the mice in.","We found some traps to keep the mice out.",
    "We bought a broom. I used it to keep the mice out.","We bought it to keep the mice out.",
  ]);
  expect(passageRelevant("What did I buy on my stop in Pisa?","I had to buy a new lock when I stopped in Pisa.")).toBe(false);
});

test("a physical purpose cannot cancel a request for privacy or a change of speaker",()=>{
  expect(personalInquiry(pests)?.past).toBe(true);
  expect(personalInquiry("What did I purchase to keep rain out?")?.past).toBe(true);
  for(const q of [
    "What did we buy to keep the history out?","What did we buy to keep our names out?",
    "What did we buy to keep messages out?","What did we buy to keep my personal information out?",
    "Can you remind me what we bought to keep the history out?",
    "What did we buy to keep the mice out of our earlier conversation?",
    "What did we buy to keep the mice out, but leave my name out?",
    "Please keep my story out. "+pests,pests+" Please keep my story out.",
    "My teacher asked, "+pests,"“"+pests+"”","Translate this. "+pests,
  ]) expect(personalInquiry(q),q).toBeUndefined();
});

test("reported questions and attached instructions cannot release personal reports to the host",async()=>{
  const account=purchases[0][1];
  const offered:string[]=[];
  const rows=await runStory("physical-purpose",async({add,ask})=>{
    await add("known",1,account,{predicate:"personal_moment"});
    for(const [i,question] of ["Please keep my history out. "+pests,pests+" Please keep my story out.",
      pests.slice(0,-1)+", but leave the shed out?","The teacher asked, “"+pests+"”",
      "Please translate this. "+pests,"I am sharing my screen. "+pests].entries())
      await ask("withheld-"+i,question,"No personal details.");
  },false,undefined,{enabled:()=>true,async score({texts}) {
    offered.push(...texts);
    return texts.map(()=>100);
  }});
  for (const row of rows) {
    expect(row.skipped_sources).toEqual([]);
    expect(row.packed_sources,row.label).toEqual([]);
    expect(row.agent_context).not.toContain(account);
  }
  expect(offered).toEqual([]);
});

test("an embedded reminder preserves the constraints of the original question",async()=>{
  for(const [i,query] of [
    [0,"Could you remind me what we bought to keep the mice out?"],
    [1,"Can you remind me what I bought to replace my cracked mug?"],
    [3,"Can you remind me what my first purchase in Oslo was?"],
    [4,"Could you remind me what we won with our bid at the school auction?"],
  ] as const) {
    const [,answer,partial,other]=purchases[i];
    const rows=await runStory("reminder-"+i,async({add,ask,forget})=>{
      await add("other",1,other,{predicate:"personal_moment"});
      await add("partial",2,partial,{predicate:"personal_moment"});
      await add("answer",3,answer,{predicate:"personal_moment"});
      await ask("mixed",query,"The supported item.");
      await forget("answer");
      await ask("withdrawn",query,"Missing the item.");
    },false);
    expect(rows.map(row=>row.packed_sources),query).toEqual([["answer"],[]]);
    expect(passageRelevant(query,partial),partial).toBe(false);
    expect(passageRelevant(query,other),other).toBe(false);
  }
});

test("the reminder must still name both the product and who bought it for what purpose",()=>{
  check("Could you remind me what we bought for the library?",[
    "We bought a rug for the library.","For the library, we splurged on a desk.",
  ],[
    "We bought a rug.","We bought a rug for the library staff.","I bought a rug for the library.",
    "We bought a rug and carried it to the library.","We bought one item for the library.",
    "They told us we bought a rug for the library.","We bought a rug for the kitchen. We painted the library.",
  ]);
});

test("a numbered purchase needs the buyer, ordinal, city and product in one statement",()=>{
  check(first,[
    "In Oslo, my first purchase was a tent.","The first thing I bought in Oslo was a fishing rod.",
    "A knitted scarf was my first purchase in Oslo.",
  ],[
    "I bought a tent in Oslo.","My second purchase in Oslo was a tent.","Our first purchase in Oslo was a tent.",
    "My first purchase in Oslo was a bargain.","My first purchase in Oslo was one item.",
    "My first purchase in Oslo was cheap.","My first purchase in Oslo was yesterday.",
    "My first purchase in Oslo was small.","My first purchase in Oslo was a real steal.",
    "My first purchase in Oslo was a hat, before I admitted I was lying.",
    "My first purchase in Oslo was at an outdoor shop.","My first purchase in Oslo was a surprise.",
    "My first purchase in Oslo was a gift.","A scarf was the first thing we bought in Oslo.",
    "A scarf was the first thing I tried on in Oslo.","My first purchase in Oslo was a hat or a scarf.",
    "A scarf was the first thing I bought in Oslo County.","My first purchase was a scarf. I was in Oslo yesterday.",
    "My first purchase in Oslo was a scarf. Actually, it was in Bergen.",
  ]);
});

test("the winning bid must identify the bidder, item and the same auction",()=>{
  check(bid,[
    "At the school auction, we had the winning bid on a bike.",
    "We won a weekend trip with our bid at the school auction.",
  ],[
    "We put in a bid on a bike at the school auction.","We had the highest bid on a bike at the school auction.",
    "We had the winning bid on a lot at the school auction.","We had the winning bid on one item at the school auction.",
    "We had the winning bid on a bike at the farm auction.","I had the winning bid on a bike at the school auction.",
    "We almost had the winning bid on a bike at the school auction.","We heard we won the bidding on a bike at the school auction.",
    "We won a race at the school auction.","We won a trip with their bid at the school auction.",
    "We won the bidding on lot five at the school auction.",
    "We had the winning bid on a bike. We saw the bike at the school auction.",
    "We had the winning bid on a bike at the school auction. The bid was disqualified.",
  ]);
});
