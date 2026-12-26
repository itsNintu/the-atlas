import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const deliveries=[
  ["Who did I send the exhibition postcards to in Parma?",
    "I mailed the exhibition postcards to Uncle Felix in Parma along with a little note.",
    "I sent the exhibition postcards off to Parma in a yellow envelope.",
    "I sent the exhibition postcards to Jonas in Milan."],
  ["Who did we send our proposal to at Sunfield?",
    "We sent our proposal to Nora Wells at Sunfield by email.",
    "We sent Sunfield our proposal yesterday.",
    "We sent our proposal to Peter at Eastby and met him at Sunfield later."],
  ["Who did we send the care package to in York?",
    "We packed a care package for Izzy in York and shipped it to her.",
    "We sent the care package to York last night.",
    "We packed the care package for Jack in York and shipped it to Oliver in Rome."],
  ["Who did we pass our camera to for the family portrait?",
    "For the family portrait we passed a tourist our camera and stood together.",
    "We passed around our camera for the family portrait.",
    "We passed our camera to Pippa during lunch and posed for the family portrait later."],
  ["Who did I hand the map to for the nature walk?",
    "I handed the map to Bea for the nature walk.",
    "I handed out the map for the nature walk.",
    "I handed the map to Jasper for the afternoon hike."],
  ["To whom did I send the letter of recommendation?",
    "I sent a letter of recommendation to Dr. Shaw at the college.",
    "I sent the letter of recommendation in a padded envelope.",
    "I sent a letter of complaint to Paul."],
  ["Who borrowed my power drill?",
    "Nina borrowed my power drill to install the new shelves.",
    "I loaned out my power drill to help with the shelves.",
    "I borrowed a power drill from Stan."],
  ["Do you remember who I forwarded the hotel receipt to?",
    "The hotel receipt finally arrived. I forwarded it straight to Lorenzo for his records.",
    "I checked the bill and forwarded the hotel receipt from the car.",
    "The hotel confirmation arrived. I forwarded it straight to Rachel."],
  ["Who did we hand the silver medal to at the ceremony?",
    "At the ceremony, we called Clara Dale up to the stage and presented her with the silver medal.",
    "We handed out the silver medal at the ceremony.",
    "We presented Julia with the silver medal at the fundraiser."],
  ["Who did I toss the frisbee to on the second play?",
    "I turned left on the second play and tossed the frisbee to Hana.",
    "I tossed the frisbee high on the second play.",
    "On the second play I turned left and Riley tossed the frisbee to Sam."],
  ["Who did we drop the stew off with?",
    "Niamh still had a fever, so we dropped off some beef stew with her before lunch.",
    "We dropped the stew off in the morning.",
    "Bess was with Laura, so we dropped off the stew with her."],
  ["Who did I hand my library card to?",
    "I looked in both pockets before I finally found my library card and handed it to the clerk.",
    "I finally found my library card and handed it over.",
    "I found my library card and the receipt and handed it to Will."],
  ["Who did I pass the notebook to after my talk?",
    "I finished my talk by thanking my hosts, then passed Evelyn the notebook.",
    "I passed around the notebook after my talk.",
    "I passed the notebook to Rashid before my talk."],
  ["Who did we return the projector to?",
    "After the film we gave Daisy her projector back and thanked her for the loan.",
    "We returned the projector two days early.",
    "We gave the projector to Lina for the new studio."],
  ["Who did I return the blue jacket to?",
    "I took the blue jacket back to Dr. Pratt after class.",
    "I took the blue jacket back after practice.",
    "I returned the brown jacket to Jordan."],
  ["Which assistant did we give the spare tablet?",
    "We set up a chair for our new assistant Hugo and gave him the spare tablet.",
    "We gave the spare tablet away after getting new ones.",
    "We gave Fiona, our assistant, the spare phone."],
  ["Who received the cake I brought over on Saturday?",
    "On Saturday I took a plum cake over to Mrs. Fields. It was warm from the oven.",
    "I brought a cake over on Saturday before the game.",
    "On Friday I brought the cake over to Amy."],
  ["Who did we leave the ferns with over summer?",
    "We went away for the summer and left the ferns in Aunt Dana's care.",
    "We left the ferns in our kitchen over summer.",
    "We left the ferns with Ian during the winter."],
] as const;

for(const [i,[question,direct,partial,other]] of deliveries.entries()) {
  test("the recipient and the requested detail belong to the same handoff — "+question,async()=>{
    for (const ordinary of [true,false]) {
      expect(passageRelevant(question,direct,ordinary),direct).toBe(true);
      for (const control of [partial,other])
        expect(passageRelevant(question,control,ordinary),control).toBe(false);
    }
    for (const reader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("handoff-context-"+i,async({add,ask,forget})=>{
        const put=(key:string,day:number,text:string)=>add(key,day,text,{predicate:"personal_moment"});
        await put("other",1,other);
        await ask("alone",question,"Unknown.");
        await put("partial",2,partial);
        await put("direct",3,direct);
        await ask("mixed",question,"A documented recipient.");
        await forget("direct");
        await ask("withdrawn",question,"Unknown.");
        await forget("other");
        await ask("partial",question,"Unknown.");
      },false,undefined,reader?{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(text=>text===direct?15:90);
        },
      }:undefined);
      expect(rows.map(row=>row.packed_sources)).toEqual([[],["direct"],[],[]]);
      for (const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.agent_context.includes(direct),row.label).toBe(row.label==="mixed");
        for (const control of [partial,other]) expect(row.agent_context).not.toContain(control);
      }
      for (const control of [partial,other]) expect(offered).not.toContain(control);
    }
  });
}

test("an address, later action or different recipient cannot identify someone in a named place",()=>{
  const question=deliveries[0][0];
  for (const text of [
    "I sent the exhibition postcards to the office in Parma.",
    "I sent the exhibition postcards to Marie to use in Parma.",
    "I sent the exhibition postcards to Marie's hotel in Parma.",
    "I sent the exhibition postcards to Marie in Parma Heights.",
    "I sent the exhibition postcards to Marie for a show in Parma.",
    "I sent the exhibition postcards to Marie and went to a show in Parma.",
    "I sent the exhibition postcards to Marie in Milan. I stayed in Parma.",
    "I sent the exhibition postcards to Marie in Milan, then met Marie in Parma.",
    "I sent the exhibition postcards to Marie in Parma and Zoe in Turin.",
    "I packed the exhibition postcards for Jo and Lee in Parma and sent them to her.",
    "I packed the exhibition postcards for Jo in Parma and David sent them to her.",
    "I packed the exhibition postcards for Jo in Parma and sent them to her in Turin.",
    "I prepared the exhibition postcards for Jo in Parma and almost sent them to her.",
    "I sent the exhibition postcards to Jo in Parma. No, it was Alex.",
  ]) for (const ordinary of [true,false]) expect(passageRelevant(question,text,ordinary),text).toBe(false);
});

test("a purpose is part of the handoff and a qualifier is part of the letter",()=>{
  for (const text of [
    "For the nature walk I checked the map and handed the map to Robin at dinner.",
    "I handed the map to Robin and bought a guide for the nature walk.",
    "I handed the map to Robin for the nature walk committee.",
    "I handed the map to Robin to pass to Adam for the nature walk.",
    "I stayed for the nature walk and handed the map to Robin for a lesson.",
    "I handed the map to Robin. I got a coat for the nature walk.",
  ]) expect(passageRelevant(deliveries[4][0],text),text).toBe(false);
  for (const text of [
    "I sent a letter to the dean of recommendations.",
    "I sent the letter to Chloe for a recommendation.",
    "I sent a letter of complaint to Paul. He asked for a recommendation.",
    "I sent a letter of support to Pam at her recommendation.",
  ]) expect(passageRelevant(deliveries[5][0],text),text).toBe(false);
});

test("a planned use does not supply the borrowing date or identify the borrower",()=>{
  for (const [ask,text] of [
    ["Who borrowed my power drill?", "I lent my power drill to install the new cabinets."],
    ["Who borrowed my power drill?", "I claimed Nina borrowed my power drill to install the cabinets."],
    ["Who borrowed my power drill?", "Nina borrowed my power drill to install the cabinets from Neil."],
    ["Who borrowed my power drill?", "Nina borrowed my power drill to install the cabinets without my permission."],
    ["Who borrowed my power drill for the fair?", "Nina borrowed my power drill to install the stalls for the fair."],
    ["Who borrowed my power drill on Monday?", "Nina borrowed my power drill to fix her shelves on Monday."],
    ["Who borrowed my power drill?", "Nina almost borrowed my power drill to fix her shelves."],
  ]) expect(passageRelevant(ask,text),text).toBe(false);
});

test("a separate action, actor or uncertain handoff breaks the link",()=>{
  for (const [i,text] of [
    [7,"The hotel receipt and the bill arrived. I forwarded it straight to Gregg."],
    [7,"I got the hotel receipt. We forwarded it straight to Frances."],
    [8,"At the ceremony, we called Eva and Linda up to the stage and presented her with the silver medal."],
    [8,"At the ceremony, we called Eva to the stage and Leo presented her with the silver medal."],
    [8,"At the ceremony, we called Eva to the stage and presented her with the bronze medal."],
    [8,"At the ceremony, we almost presented Eva with the silver medal."],
    [9,"I turned left and Ray left on the second play and tossed the frisbee to Greg."],
    [9,"I turned left on the second play and almost tossed the frisbee to Adam."],
    [10,"Linda still had her sister there so we dropped the stew off with her."],
    [11,"I still had my library card. Will finally found his library card and handed it to the clerk."],
    [11,"I found my library card, but Hilary handed it to the clerk."],
    [11,"I only thought I found my library card and handed it to the clerk."],
    [12,"I finished my talk by thanking the hosts, then Sam passed Evelyn the notebook."],
    [12,"I finished my talk by thanking the hosts, then passed Evelyn the notebook before my talk."],
  ] as const) expect(passageRelevant(deliveries[i][0],text),text).toBe(false);
});

test("a gift, an address or giving something away cannot name the person we returned it to",()=>{
  const q=deliveries[13][0];
  for(const text of [
    "We gave the projector back to Marion.",
    "We returned the projector to the projectionist.",
    "We brought Ben his projector back.",
    "We handed back the projector to Tina.",
  ]) expect(passageRelevant(q,text),text).toBe(true);
  for(const text of [
    "We gave Kate the projector and got the deposit back.",
    "We gave the projector to Sarah on our way back.",
    "We gave the projector away and gave the screen back to Kate.",
    "We returned the projector to its box.",
    "We returned the projector to Nathan's studio.",
    "We took the projector back to the store.",
    "We gave Vera the projector cables back.",
    "We returned the projector without telling Anne.",
    "We drove back to Stan and gave him the projector.",
    "Elliot gave the projector back to us.",
    "We almost returned the projector to Will.",
    "I heard that we gave Drew his projector back.",
    "We returned the projector to Luke. Actually, I meant Lucy.",
    "We returned the projector to José and then returned it to Lee.",
    "We gave the projector back to Kai. We gave it back to Fred too.",
  ]) for(const ordinary of [true,false]) expect(passageRelevant(q,text,ordinary),text).toBe(false);
});

test("a requested role needs an explicit matching recipient for the item",()=>{
  const q=deliveries[15][0];
  for (const text of [
    "We gave our assistant Thea the spare tablet.",
    "We gave Cam, our new assistant, the spare tablet.",
    "We gave the spare tablet to our assistant Aya.",
  ]) expect(passageRelevant(q,text),text).toBe(true);
  for (const text of [
    "We gave our assistant the spare tablet.",
    "We gave our assistant's manager the spare tablet.",
    "We gave the spare tablet to Eva. Our assistant is on vacation.",
    "We gave the spare tablet to Ted for our assistant Sue.",
    "Our assistant Bea printed the label and we gave Ted the spare tablet.",
    "We bought the spare tablet for assistant Jo and gave it to Ted.",
    "We set up a table for our assistant Joel and his manager and gave him the spare tablet.",
    "We set up a chair for our assistant Betty and gave her the spare tablet case.",
  ]) expect(passageRelevant(q,text),text).toBe(false);
});

test("keep a delivery day and a period of care attached to the requested exchange",()=>{
  for(const [index,text] of [
    [16,"I brought the cake over to Mae on Saturday."],
    [17,"We left the ferns with June over the summer."],
  ] as const) expect(passageRelevant(deliveries[index][0],text),text).toBe(true);
  for(const [index,text] of [
    [16,"On Saturday I took a cake over to the house."],
    [16,"I bought a cake for Kai on Saturday."],
    [16,"I brought a cake over to Lee for the dinner on Saturday."],
    [16,"On Saturday I baked the cake. I took it to Bea on Friday."],
    [16,"On Saturday I almost took the cake over to Mabel."],
    [16,"I took the cake over to Kit on Saturday. My mistake, it was Alice."],
    [17,"We left the ferns with Martha before summer."],
    [17,"We left the ferns with Martha and went swimming over summer."],
    [17,"We kept the ferns in storage over summer and left the keys with Tina."],
    [17,"We went away for the summer and left the ferns with Martha in winter."],
    [17,"We went south for the summer and left the ferns in Ron's office."],
    [17,"We went away for the summer and Theo left the ferns in Ron's care."],
  ] as const) expect(passageRelevant(deliveries[index][0],text),text).toBe(false);
});
