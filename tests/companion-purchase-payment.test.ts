import {expect,test} from "bun:test";
import {passageRelevant} from "../src/companion-passages.ts";
import {runStory} from "../scripts/companion-agent-transfer.ts";

// A place or payment alone leaves the purchased item unknown. Check
// the same-buyer sale by itself, with a rival and after withdrawal.
const scenes=[
  ["What did I pay for at the station kiosk with that five-dollar bill?",
    "I used that five-dollar bill to pay for a puzzle book at the station kiosk and got a dollar back.",
    "I spent that five-dollar bill at the station kiosk and put the receipt away.",
    "I paid for a pocket map at the station kiosk with my bank card."],
  ["What did we buy with the credit from returning those lamps?",
    "We returned those lamps for store credit and used it to buy an oak stool.",
    "We made a purchase with the credit from returning those lamps.",
    "We used the credit from returning a rug to buy a blanket at the same shop as those lamps."],
  ["Can you remind me what I paid for out of the club raffle money?",
    "I used the club raffle money to pay for a new flag.",
    "I spent the club raffle money while the chair was away.",
    "I paid for a bench out of the club dues. The raffle money was still in the bank."],
  ["I had a gift card from my graduation. What did I use it to buy?",
    "I bought a red sweater with the gift card I got at my graduation.",
    "I used my graduation gift card at the mall. It covered the full purchase.",
    "I used the gift card from my birthday to buy a backpack."],
  ["What did we buy with our arcade tickets?",
    "We cashed in our arcade tickets and used them to buy a toy truck.",
    "We spent our arcade tickets on one item.",
    "We bought candy with loose change at the arcade while we saved our tickets."],
  ["What did I purchase with the grant for my music program?",
    "I purchased three music stands with the grant for my music program.",
    "I made a purchase with the grant for my music program.",
    "I purchased two speakers for my music program with my savings while waiting for the grant."],
  ["What did we pay for at the flower shop the evening of the recital?",
    "The evening of the recital we paid for a bunch of daisies at the flower shop.",
    "We made a purchase at the flower shop the evening of the recital.",
    "We paid for roses at the flower shop the evening after the recital."],
  ["What did I pay the baker for at the winter fair?",
    "I paid the baker for a rye loaf at the winter fair.",
    "At the winter fair I paid the baker while the band played.",
    "I paid the farmer for apples at the winter fair and chatted with the baker afterward."],
  ["What was the only thing I purchased at the school auction?",
    "I made just one purchase at the school auction, a portrait of a sailor.",
    "I purchased just one thing at the school auction.",
    "I made just one purchase at a different auction, a framed picture of the school."],
] as const;

for (const [index,[question,answer,...unrelated]] of scenes.entries()) {
  test("the buyer, purchase and qualifiers must match — "+question,()=>{
    for(const ordinary of [false,true]) {
      expect(passageRelevant(question,answer,ordinary),answer).toBe(true);
      for(const other of unrelated) expect(passageRelevant(question,other,ordinary),other).toBe(false);
    }
  });
  test("only the supported purchase reaches the host — "+question,async()=>{
    for (const compare of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("purchase-payment-"+index,async({add,ask,forget})=>{
        await add("answer",4,answer,{predicate:"personal_moment"});
        await ask("alone",question,"The item.");
        for (const [i,text] of unrelated.entries()) await add("other"+i,2+i,text,{predicate:"personal_moment"});
        await ask("mixed",question,"The item.");
        await forget("answer");
        await ask("removed",question,"Unknown.");
      },false,undefined,compare ? {enabled:()=>true,async score({texts}){
        offered.push(...texts);
        return texts.map(text=>text===answer ? 10 : 90);
      }}:undefined);
      for (const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="removed" ? [] : ["answer"]);
        expect(row.agent_context.includes(answer),row.label).toBe(row.label!=="removed");
        for (const other of unrelated) expect(row.agent_context).not.toContain(other);
      }
      for (const other of unrelated) expect(offered).not.toContain(other);
    }
  });
}

function compare(index:number,positive:string[],negative:string[]) {
  const question=scenes[index][0];
  for (const ordinary of [false,true]) {
    for (const line of positive) expect(passageRelevant(question,line,ordinary),line).toBe(true);
    for (const line of negative) expect(passageRelevant(question,line,ordinary),line).toBe(false);
  }
}

test("a named bill or seller has to belong to the same payment and place",()=>{
  compare(0,[
    "At the station kiosk I bought a paper fan with that five-dollar bill.",
  ],[
    "I bought a postcard with that five-dollar bill.",
    "I used that five-dollar bill to buy an ice cream while my aunt was at the station kiosk.",
    "I used that five-dollar bill to order a hat at the station kiosk.",
    "I used that five-dollar bill to pay for a hat at the station kiosk before the payment was declined.",
    "I paid for a map with a different five-dollar bill at the station kiosk.",
    "I paid for a hat with that five-dollar bill at the newsstand. I stopped at the station kiosk later.",
  ]);
  compare(7,["At the winter fair I paid the baker for a plum tart."],[
    "I paid the baker for a loaf.",
    "I paid the baker for a loaf after we met at the winter fair.",
    "I paid the baker for a loaf or a pastry at the winter fair.",
    "I paid the baker for one item at the winter fair.",
    "I bought a loaf from the farmer at the winter fair. The baker walked by.",
  ]);
});

test("credit and prize tokens cannot change owner, origin or number",()=>{
  compare(1,["We returned those lamps for credit and used it to pay for a bookcase."],[
    "We returned the chairs for store credit and used it to buy a desk.",
    "We returned those lamps for cash and used it to buy a desk.",
    "We returned those lamps for store credit and I used it to buy a desk.",
    "We returned those lamps for store credit and used them to buy a desk.",
    "We returned those lamps for store credit and used it to buy a desk. We did not pay for it.",
  ]);
  compare(4,["We spent our arcade tickets on a green yo-yo."],[
    "We cashed in our arcade tickets and used it to buy a whistle.",
    "We cashed in our arcade tickets and used them to buy a prize.",
    "We cashed in our arcade tickets and used them to buy whatever was left.",
    "We cashed in our arcade tickets and used them to buy a toy. My card transaction failed.",
  ]);
});

test("a charge must use the specified money and identify its product",()=>{
  compare(2,["I paid for a printer out of the club raffle money."],[
    "I paid for my purchase out of the club raffle money.",
    "I paid for another purchase out of the club raffle money.",
    "I placed an order using the club raffle money for a book.",
    "I paid for a book out of the club raffle money. My payment failed.",
  ]);
  compare(3,["I used the gift card I received for my graduation to buy a jacket."],[
    "I bought a jacket with the gift card I received at my sister's graduation.",
    "I bought a jacket with the gift card my dad got at my graduation.",
    "My dad bought a jacket with the gift card I got at my graduation.",
    "I used the gift card I received for my graduation to order a jacket.",
  ]);
  compare(5,["I used the grant for my music program to buy two keyboards."],[
    "I bought a drum with the grant for our music program.",
    "I bought a drum with the grant for my music program fundraiser.",
    "I bought a drum with the grant and used it for my music program.",
    "I ordered a drum with the grant for my music program.",
  ]);
});

test("the date of a named occasion must date the payment itself",()=>{
  compare(6,["We paid for lilies at the flower shop on the evening of the recital."],[
    "We paid for lilies at the flower shop the evening of the recital rehearsal.",
    "We paid for lilies at the flower shop for the evening of the recital.",
    "We paid for lilies at the flower shop and delivered them the evening of the recital.",
    "We paid for lilies at the flower shop. The evening of the recital we delivered them.",
    "The evening of the recital we left, and the next day we paid for lilies at the flower shop.",
    "The evening of the recital we paid for lilies after visiting the flower shop.",
  ]);
});

test("the day before or after a short event name still requires that exact event",()=>{
  for (const link of ["before","after"]) {
    const question="What did we buy at the kiosk the day "+link+" the fair?";
    const report="We paid for biscuits at the kiosk the day "+link+" the fair";
    expect(passageRelevant(question,report+".")).toBe(true);
    expect(passageRelevant(question,report+" rehearsal.")).toBe(false);
    expect(passageRelevant(question,report.replace(link,"of")+".")).toBe(false);
  }
});

test("an appraisal or an amount leaves the purchased item unnamed",()=>{
  compare(8,["I made one purchase at the school auction, a glass bowl in shades of purple."],[
    "I made one purchase at the school auction, a disappointment.",
    "I made one purchase at the school auction, a real steal.",
    "I made one purchase at the school auction, a lot of money.",
    "I made one purchase at the school auction, a small item.",
    "I made one purchase at the school auction, a toy. That was only a plan.",
    "I made one purchase at the school auction, a toy. I made that up.",
  ]);
});

test("a payee and a funding source can both constrain one payment",()=>{
  const question="What did I pay the baker for at the winter fair using that five-dollar bill?";
  expect(passageRelevant(question,"I paid the baker for a loaf using that five-dollar bill at the winter fair.")).toBe(true);
  for (const other of [
    "I paid the baker for a loaf at the winter fair with a different bill.",
    "I paid the farmer for a loaf at the winter fair using that five-dollar bill.",
    "I paid the baker for a loaf using that five-dollar bill.",
    "I used that five-dollar bill to buy a loaf at the winter fair.",
  ]) expect(passageRelevant(question,other),other).toBe(false);
});
