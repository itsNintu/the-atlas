import {expect,test} from "bun:test";
import {passageRelevant} from "../src/companion-passages.ts";
import {runStory} from "../scripts/companion-agent-transfer.ts";

// A shared verb, object and time leave the person unresolved. Do the
// direct and inverse accounts identify exactly this handoff?
const examples=[
  ["Do you remember who got my extra ferry ticket on Monday?",
    "I gave Petra my extra ferry ticket on Monday and she paid me back.",
    "I gave away my extra ferry ticket on Monday.",
    "I gave my extra ferry ticket to Eli on Sunday. We met again on Monday."],
  ["Can you remind me who I sent the budget notes to by email?",
    "I sent Farah the budget notes by email.",
    "I sent the budget notes by email after lunch.",
    "I sent the budget notes to Glen by post and sent my thanks by email."],
  ["Who did we send our concert recording to on a memory stick?",
    "We put our concert recording on a memory stick and sent it to Otto.",
    "We sent our concert recording on a memory stick.",
    "We sent Pia our concert recording as a link. We kept a copy on a memory stick."],
  ["Who wound up with the spare lantern I gave away at the campsite?",
    "At the campsite I gave my spare lantern to Jasmin.",
    "I gave away my spare lantern at the campsite.",
    "I gave my spare lantern to Paula at the dock and left my bag at the campsite."],
  ["Who was it that borrowed my hiking boots for the weekend?",
    "My hiking boots needed cleaning. I lent them to Miriam for the weekend.",
    "I lent out my hiking boots for the weekend.",
    "I lent Nora my hiking boots for the camp trip."],
  ["Who borrowed our bicycle in April?",
    "Hiro borrowed our bicycle in April to get to work.",
    "Someone borrowed our bicycle in April.",
    "Alice borrowed our bicycle in March to ride in April."],
  ["Who borrowed my charger while I was in school?",
    "While I was in school, Estelle borrowed my charger to try it.",
    "Someone borrowed my charger while I was in school.",
    "My friend Ada borrowed my charger while I was in hospital."],
  ["Which friend borrowed my bike for graduation?",
    "My friend Finn borrowed my bike for graduation.",
    "One of my friends borrowed my bike for graduation.",
    "My cousin Jenna borrowed my bike for graduation."],
  ["What was the name of the teacher I lent my atlas to before the concert?",
    "I lent my atlas to my teacher Rose before the concert.",
    "I lent my atlas to my teacher before the concert.",
    "I lent my atlas to my teacher Max after the concert."],
  ["Who did I give my first woodcut to as a present?",
    "My first woodcut came out well. I gave it to Nisha as a present and she framed it.",
    "I gave away my first woodcut as a present.",
    "I gave Milo my first woodcut to frame as a present for Alice."],
  ["Did I ever tell you who I handed my train ticket to?",
    "I handed my train ticket straight to Ingrid before boarding.",
    "I handed in my train ticket at the gate.",
    "I handed Sam my train schedule."],
  ["Who did I leave my toolbox with over winter break?",
    "I left my toolbox with Ruth over winter break so she could use it.",
    "I left my toolbox with someone over winter break.",
    "I left my toolbox with Leon over spring break."],
  ["Can you remind me who I lent the rowboat to the day the lake froze?",
    "On the day the lake froze I lent the rowboat to Fatima.",
    "I lent the rowboat out the day the lake froze.",
    "I lent the rowboat to Jerry the day the lake thawed."],
  ["Who did I wire the money for the plane ticket to?",
    "I wired Mo the money for the plane ticket from the bank.",
    "I wired the money for the plane ticket from the bank.",
    "I wired the money for a bus ticket to Mel."],
  ["Who did we send the signed contract back to?",
    "We signed the contract at home and sent it back to Ariel.",
    "We sent the signed contract back after lunch.",
    "We sent the signed contract to Paul for the first time."],
  ["When our club closed, who got the badge we gave away?",
    "We gave our badge to Rosie when the club closed.",
    "When our club closed we gave away the badge.",
    "Our treasurer gave his badge to Quentin when our club closed."],
  ["Remember our trip to the orchard? Who borrowed my picnic basket there?",
    "I lent Dawn my picnic basket at the orchard.",
    "I lent out my picnic basket at the orchard.",
    "I lent Mark my picnic basket at the river."],
  ["I recall cooking extra soup on Tuesday. Who did I give the spare bowl to?",
    "I cooked an extra bowl of soup on Tuesday and gave it to Val.",
    "I cooked an extra bowl of soup on Tuesday. I gave it away that night.",
    "I cooked an extra bowl of broth on Tuesday and gave it to Derek."],
  ["We had three copies of the trail map. Who received the one we passed on?",
    "We had three copies of the same trail map until we passed one on to Lou.",
    "We had three copies of the trail map and passed one on last night.",
    "Willa passed us one of the three copies of the trail map."],
  ["The first tin of green tea from my shop, who got it from me?",
    "I sold the first tin of green tea at my shop to Ricardo.",
    "I sold the first tin of green tea at my shop right after opening.",
    "I sold the first tin of black tea at my shop to Elvira."],
  ["Which volunteer got the bronze medal I awarded for service?",
    "I awarded a bronze medal to Sana for service. She was the only volunteer who came every week.",
    "I awarded a volunteer a bronze medal for service.",
    "I awarded the bronze medal to the volunteer Jack for sportsmanship."],
  ["Who did I hand my sketchbook to for that portrait by the lake?",
    "By the lake I handed Jo my sketchbook for a portrait, then sat down.",
    "By the lake I handed over my sketchbook for a portrait.",
    "I handed my sketchbook to Kai for a portrait by the river."],
  ["Who did we forward the draft proposal to from our personal account?",
    "We forwarded the draft proposal to Selena from our personal account.",
    "We forwarded the draft proposal from our personal account during the meeting.",
    "We forwarded the draft proposal to Gina from our work account."],
  ["Who ended up with our spare umbrella at the parade?",
    "Our spare umbrella went to Felipe at the parade. He needed it most.",
    "We gave away our spare umbrella at the parade.",
    "My spare umbrella went to Leah at the parade."],
  ["Who received my letter from the islands?",
    "I mailed Tony a letter from the islands. He got it on Monday.",
    "I sent my letter from the islands on Monday.",
    "I mailed a letter from the islands to Lina. It came back undelivered."],
  ["At the regatta, who did I pass the flag to?",
    "I rode the first leg of the regatta. Morgan took the flag from me halfway along the canal.",
    "I rode the first leg of the regatta and passed the flag at the turn.",
    "At the regatta, I took the flag from Adrian."],
  ["Before the recital, who did we hand the sheet music to?",
    "Fatima left with the sheet music we handed her before the recital.",
    "Before the recital we handed out the sheet music.",
    "Henry went home with the sheet music we handed him after the recital."],
  ["Who borrowed our sleeping mats that time we went camping for the week?",
    "We went camping for the week with family. Vera borrowed our sleeping mats to stay warm.",
    "We went camping for the week. Someone borrowed our sleeping mats.",
    "We went hiking for the week. Oleg borrowed our sleeping mats."],
  ["Who did we hand the tin with the buttons to at sewing club?",
    "At sewing club we handed the tin with the buttons to Ana.",
    "We handed over the tin with the buttons at sewing club.",
    "We handed Monika the tin with the pins at sewing club."],
  ["Who did I surprise with a kite on their first day at the beach?",
    "I surprised Lin with a kite on her first day at the beach.",
    "I gave somebody a surprise kite on their first day at the beach.",
    "I surprised Jo with a kite on his last day at the beach."],
] as const;

for (const [question,answer,incomplete,other] of examples) {
  test("a transfer keeps its original role and circumstances — "+question,()=>{
    for (const ordinary of [false,true]) {
      expect(passageRelevant(question,answer,ordinary),answer).toBe(true);
      for (const text of [incomplete,other,answer+" I got that wrong."])
        expect(passageRelevant(question,text,ordinary),text).toBe(false);
    }
  });
}

test("qualifiers of the gift, date and delivery cannot move between acts",()=>{
  for(const [index,controls] of [
    [0,[
      "I gave Petra and Vera my extra ferry ticket on Monday.",
      "I gave my extra ferry ticket to Petra and Vera on Monday.",
      "I gave my extra ferry ticket to Petra on Friday and she boarded on Monday.",
      "On Monday I gave Petra my extra ferry ticket on Wednesday.",
      "I gave away my extra ferry ticket on Monday and went to Dad.",
      "I gave my extra ferry ticket to Luna to use on Monday.",
      "I gave Petra my extra ferry ticket yesterday. We walked on Monday.",
      "I gave Petra my extra train ticket on Monday. My ferry ticket stayed in my pocket.",
      "I gave Petra our extra ferry ticket on Monday.",
      "I gave Petra my extra ferry ticket on Monday and gave it to Ada later.",
    ]],
    [1,[
      "I almost sent Farah the budget notes by email.",
      "I texted Farah the budget notes by email.",
      "I sent the budget notes to Grace by email. It may have been Darren.",
      "I sent the budget notes to Rose by email. Then to Isaac.",
      "I sent the budget notes to Sofia, Anna by email.",
      "I sent the budget notes to Elsa by email and my manager too.",
      "I sent the budget notes to Elsa by email. Correction, her name was Ines.",
      "I sent the budget notes to Farah and Toni by email.",
      "I sent the budget notes to Farah to approve by email.",
      "I sent the budget notes to Farah by post. She replied by email.",
      "I sent the budget notes to Farah by mail and the receipts by email.",
      "Mira told me I sent Farah the budget notes by email.",
      "I sent Farah the budget notes by email, then sent them to Etienne.",
    ]],
    [2,[
      "We put our concert recording on a memory stick and sent it to Otto by email.",
      "We put our concert recording on a memory stick. I sent it to Otto.",
      "We sent Otto our concert recording to keep on a memory stick.",
      "We sent Otto our concert recording by email and also put it on a memory stick.",
    ]],
    [3,[
      "My spare lantern went to Jules at the campsite.",
      "I gave my spare lantern to Julio to keep at the campsite.",
      "At the campsite I gave my spare lantern to Lia at the pier.",
      "I gave my spare lantern to Lia at the campsite office.",
    ]],
    [4,[
      "I lent Levi my hiking boots to try for the weekend.",
      "I lent Alicia my boots for the weekend.",
      "My hiking boots were too big for Nell. I lent my brother's boots to Nell for the weekend.",
      "My hiking boots were good. Aisha lent them to Jo for the weekend.",
      "My hiking boots and socks needed cleaning. I lent them to Andrea for the weekend.",
      "My hiking boots were too small. I lent it to Dave for the weekend.",
    ]],
    [5,[
      "Felix borrowed our bicycle to ride in April.",
      "Felix borrowed our bicycle in April. Then Noor borrowed it.",
      "Felix borrowed our bicycle in April and we lent it to Cora too.",
      "Felix borrowed our bicycle from Chris in April.",
      "Felix borrowed our bicycle in April without permission.",
      "Felix borrowed our bicycle in March. He returned it in April.",
      "In April we borrowed a bicycle from Rita.",
      "Tanya said Felix borrowed our bicycle in April.",
    ]],
    [7,[
      "I lent a friend my bike for graduation.",
      "I lent my friend Lucas my bike for graduation rehearsal.",
      "My friend Jason asked to borrow my bike for graduation.",
      "I lent my friend Nico my bike for Christmas and gave him a lock for graduation.",
    ]],
    [8,[
      "Lena, my neighbor, borrowed my atlas before the concert. She was a teacher.",
      "I lent my atlas to my teacher before the concert. We met Frank.",
      "I lent the atlas cover to my teacher Donna before the concert.",
      "I lent my atlas to my teacher Dana before the concert rehearsal.",
    ]],
    [9,[
      "I gave the first woodcut to Aaron as a present.",
      "My first woodcut was beside the painting. I gave it to Zara as a present.",
      "I gave my first woodcut to Rani to frame for Jo as a present.",
      "I gave my first woodcut to Rani on loan. I bought her flowers as a present.",
      "I gave my first woodcut to Rani as a present and to Jo later.",
    ]],
    [10,[
      "I handed in my train ticket to the machine.",
      "I gave Hugo my train ticket holder.",
      "I handed Laura my train ticket. Wait, it was Semira.",
      "I handed my train ticket to Laura, Peter and Lee.",
    ]],
    [11,[
      "I left my toolbox with Eric over winter break last year. I was mistaken.",
      "I left my toolbox with Kim over winter break. I left it with Frank too.",
      "I left my toolbox with Kim over winter break. I let the manager take it home.",
      "I left my toolbox with Eric for him to use over winter break.",
      "I left my toolbox with Lara over winter break rehearsals.",
    ]],
    [12,[
      "I lent Alice the rowboat the day before the lake froze.",
      "I lent Alice the rowboat before the day the lake froze.",
      "I lent Alice the rowboat and we met the day the lake froze.",
      "I lent Alice the rowboat to use the day the lake froze.",
    ]],
    [13,[
      "I wired the money for the plane ticket to the bank.",
      "I wired the money for the plane ticket to pay for the flight.",
      "I wired Stella money for another plane ticket.",
      "I wired someone the money for the plane ticket.",
      "I wired Olga the money for the plane ticket. No, I wired it to Steve.",
    ]],
    [14,[
      "We signed the contract and faxed it to Carl. He sent it back to me.",
      "I signed the contract and we sent it back to Di.",
      "We sent the contract back to Lea and signed a release.",
      "We sent the signed contract to Lea on the way back to town.",
      "We sent the signed contract to Hugo and took a parcel back to Lea.",
    ]],
    [15,[
      "I gave my badge to Greta when our club closed.",
      "We gave our badge to Greta when our club opened.",
      "We gave our badge to Greta when my club closed.",
    ]],
    [16,[
      "I lent my picnic basket to Gus for a party at the orchard.",
      "I lent Emily my picnic basket at the orchard shop.",
      "I lent Emily my food basket at the orchard.",
    ]],
    [17,[
      "I cooked an extra bowl of soup on Thursday and gave it to Dean.",
      "I cooked an extra bowl of soup on Tuesday and gave the bread to Dean.",
      "We cooked an extra bowl of soup on Tuesday. I gave it to Pat.",
      "I cooked an extra bowl of soup on Tuesday. Leon took it home.",
      "I cooked an extra bowl of soup on Tuesday and gave it to Val or Dylan.",
      "I cooked an extra bowl of soup on Tuesday. I washed a plate. I gave it to Faye.",
    ]],
    [18,[
      "We had four copies of the trail map until we passed one on to Lina.",
      "We owned three copies of the trail map until I passed one on to Jeff.",
      "We owned three copies of the trail map until we passed them on to Teri.",
      "We had three copies of the trail map and passed a pen to Clara.",
      "We owned three copies of the trail map until we passed one on to a stranger.",
      "We had three copies of the trail map and two books. We passed one on to Sid.",
    ]],
    [19,[
      "I sold a tin of green tea at my shop to Fay.",
      "I sold the first tin of green tea at our shop to Fay.",
      "I sold the first tin of green tea in town to Jill. She worked at my shop.",
      "I sold the first tin of green tea at my shop to a visitor.",
      "I sold the first tin of green tea at my shop to my supplier's warehouse.",
      "We gave the first tin of green tea at my shop to a teacher.",
      "I sold the first tin of green tea at my shop to Hans, Gale.",
    ]],
    [20,[
      "I awarded a bronze medal to Kim for service.",
      "I awarded a bronze medal to an aide named Leif for service. The volunteer left too early.",
      "I awarded a bronze medal to June for service. She was the only judge at the event.",
      "I awarded a bronze medal to Selma for service. Jan was the only volunteer who attended.",
      "I awarded a bronze medal to the volunteer Faye for skits. We met for service.",
      "I awarded a bronze medal to Jun for service. She was a volunteer's guest.",
      "I awarded a bronze medal to the volunteer Joe for service training.",
    ]],
    [21,[
      "I handed Jo my sketchbook to use for a portrait by the lake.",
      "By the lake I handed Jo my sketchbook for a portrait by the sea.",
      "I handed Jo my sketchbook for a portrait and waited by the lake.",
      "I handed Jo my sketchbook for a portrait by the lake house.",
    ]],
    [22,[
      "We forwarded the draft proposal to Anne and wrote her again from our personal account.",
      "We forwarded the draft proposal to Alice to share from our personal account.",
      "We forwarded the draft proposal to Mark from my personal account.",
      "We emailed Dina the draft proposal from our personal account.",
      "We forwarded Dina the draft proposal at work. She read it from our personal account.",
    ]],
    [23,[
      "Our spare umbrella went to the lost property office at the parade.",
      "Our spare umbrella went to Miguel and Eva at the parade.",
      "Our spare umbrella went to Miguel for a party at the parade.",
      "Our spare umbrella went to Miguel at the parade. Wait, it was Ruth.",
    ]],
    [24,[
      "I mailed Tony a letter from the islands.",
      "I mailed a letter to Tony from the islands. He got home the day after.",
      "I sent Tony a letter from the islands. Meena got it by accident.",
      "I sent June a letter from the islands. She got them last week.",
      "I sent June a letter from the islands. She got it wrong.",
      "I sent June a letter from the islands. She received it as a joke.",
    ]],
    [25,[
      "We rode the first leg of the regatta. Sora took the flag from me.",
      "I rode the first leg of the regatta. Sora took the flag from us.",
      "I rode the first leg of the regatta. Sora took the flag from me two days later.",
      "I rode the first leg of the regatta. Sora took the flag from me at school.",
      "I rode the first leg of the canoe race. Sora took the flag from me.",
      "I rode the first leg of the regatta. Sora and Jon took the flag from me.",
      "I rode the first leg of the regatta. Sora took the flagpole from me.",
    ]],
    [26,[
      "Lara left with the sheet music I handed her before the recital.",
      "Jon was there. Lilly left with the sheet music we handed him before the recital.",
      "Lara left with the sheet music we handed her before the recital rehearsal.",
      "Lara left with the sheet music we handed Zoe before the recital.",
      "Lara left with the sheet music we handed her sister before the recital.",
      "Lara and Reno left with the sheet music we handed them before the recital.",
      "Lara left with the sheet music someone handed her before the recital.",
      "She left with the sheet music we handed her before the recital.",
    ]],
    [27,[
      "We went camping for the week. Vera borrowed our sleeping mats after we returned.",
      "We went camping for the week. We lent our sleeping mats to Jules at the airport.",
      "We went camping for the week. We lent our sleeping mats to Jules for another trip.",
      "We went camping for the week. Vera borrowed our sleeping mats for a trip to Greece.",
      "We went camping for the weekend. Vera borrowed our sleeping mats.",
      "We went camping for the week. Vera borrowed my sleeping mats.",
      "We went camping for the week. Vera borrowed our sleeping mats from Grace.",
      "We went camping for the week. We got home late. Vera borrowed our sleeping mats.",
      "We went camping for the week with Sam. Vera borrowed our sleeping mats last summer.",
      "We went camping for the week. Vera borrowed our sleeping bags.",
      "We went camping for the week with family. I lent our sleeping mats to Vera.",
    ]],
    [28,[
      "We handed Dara the tin at sewing club.",
      "We handed Dara the tin with the button hooks at sewing club.",
      "We counted the buttons at sewing club and handed the tin with the pins to Mara.",
      "We handed Eliza the buttons and dropped off the tin at sewing club.",
      "At sewing club we handed the buttons to Emma and the tin to Natalie.",
      "We handed Simon the tin with the buttons at dance club.",
    ]],
    [29,[
      "I brought a kite to Lin on her first day at the beach.",
      "I surprised Lin with a kite on my first day at the beach.",
      "I surprised Lin with a kite on her first day at the park.",
      "I surprised Jody with a kite at school. We met again on their first day at the beach.",
      "I visited Tom on his first day at the beach and gave him a kite.",
      "I surprised Mary with a kite at lunch and played with her on her first day at the beach.",
      "Lin surprised me with a kite on her first day at the beach.",
    ]],
  ] as const){
    for(const s of controls)expect(passageRelevant(examples[index][0],s,false),s).toBe(false);
  }
});

test("a dispatched item needs evidence of receipt, including indirect dispatches",()=>{
  const request="Who received my brochure at the fair?";
  for (const passage of [
    "I mailed Jia my brochure at the fair.",
    "Jia received my brochure at the pharmacy.",
    "Jia received our brochure at the fair.",
    "Jia received my brochure at the fair office.",
    "Someone received my brochure at the fair.",
    "Jia said Lee received my brochure at the fair.",
    "I had my brochure sent to Jia at the fair.",
    "My brochure went to Jia at the fair.",
    "My brochure went to Jia at the fair. It came back undelivered.",
    "I had my brochure sent to Jia at the fair. It was lost in transit.",
    "I sent Jia my brochure at the fair. He got it at home.",
    "I sent Jia my brochure at the fair. He got it at the fair. It was returned to sender.",
  ]) expect(passageRelevant(request,passage),passage).toBe(false);
  for (const passage of [
    "I sent Jia my brochure at the fair. He got it at the fair before noon.",
    "My brochure went to Jia at the fair. He received it at the fair.",
    "I had my brochure sent to Jia at the fair. He got it at the fair.",
    "Jia received my brochure from me at the fair.",
    "Jia received my brochure at the fair.",
  ]) expect(passageRelevant(request,passage),passage).toBe(true);
});

test("asking for a person’s name requires a name without inventing a role",()=>{
  const request="What was the name of the person whom I lent my atlas to before the recital?";
  expect(passageRelevant(request,"I lent my atlas to Diego before the recital.")).toBe(true);
  expect(passageRelevant(request,"I lent my atlas to my uncle before the recital.")).toBe(false);
  expect(passageRelevant("Which person borrowed my boots for the visit?",
    "Anna borrowed my boots for the visit.")).toBe(true);
});

test("an owned item can identify who got it without establishing who gave it",()=>{
  const [question,passage]=examples[23];
  expect(passageRelevant(question,passage)).toBe(true);
  expect(passageRelevant("Who did we give our spare umbrella to at the parade?",passage)).toBe(false);
  expect(passageRelevant("Which volunteer got the bronze medal I awarded for service?",
    "I awarded the bronze medal to the volunteer Ming for service.")).toBe(true);
});

test("a near match cannot enter protected context before or after a qualified handoff",async()=>{
  // Cover both directions, multi-sentence references, an award and
  // a sale. The optional reader deliberately prefers any distractor.
  for (const index of [0,1,2,5,14,17,19,20,22,24,25,26,27,28]) {
    const [question,direct,partial,other]=examples[index];
    for (const reader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("recipient-frame-"+index,async({add,ask,forget})=>{
        const record=(key:string,day:number,passage:string)=>add(key,day,passage,{predicate:"personal_moment"});
        await record("other",2,other);
        await ask("other",question,"Unknown.");
        await record("direct",3,direct);
        await record("partial",4,partial);
        await ask("mixed",question,"Named in the original statement.");
        await forget("direct");
        await ask("withdrawn",question,"Unknown.");
        await forget("other");
        await ask("partial",question,"Unknown.");
      },false,undefined,reader?{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(text=>text===direct?20:85);
        },
      }:undefined);
      expect(rows.map(row=>row.packed_sources),question).toEqual([[],["direct"],[],[]]);
      for (const row of rows) {
        expect(row.skipped_sources,question).toEqual([]);
        expect(row.agent_context.includes(direct),question).toBe(row.label==="mixed");
        for (const unsupported of [partial,other]) expect(row.agent_context,question).not.toContain(unsupported);
        if (row.label==="withdrawn") expect(row.source_messages,question).not.toContain("direct");
      }
      for (const unsupported of [partial,other]) expect(offered,question).not.toContain(unsupported);
    }
  }
},30000);

test("a reader cannot supply a missing surprise or container contents",async()=>{
  for (const [index,nearby] of [
    [28,"At sewing club we sorted the buttons and handed Leon the tin with the pins."],
    [29,"I visited Leo on his first day at the beach and gave him a kite."],
  ] as const) {
    const [question,,partial,other]=examples[index];
    const offered:string[]=[];
    const rows=await runStory("recipient-insufficient-"+index,async({add,ask,forget})=>{
      await add("nearby",2,nearby,{predicate:"personal_moment"});
      await ask("alone",question,"Unknown.");
      await add("partial",3,partial,{predicate:"personal_moment"});
      await add("other",4,other,{predicate:"personal_moment"});
      await ask("mixed",question,"Unknown.");
      await forget("nearby");
      await ask("withdrawn",question,"Unknown.");
    },false,undefined,{
      enabled:()=>true,
      async score({texts}) {
        offered.push(...texts);
        return texts.map(()=>100);
      },
    });
    expect(rows.map(row=>row.packed_sources),question).toEqual([[],[],[]]);
    for (const text of [nearby,partial,other]) {
      expect(offered,question).not.toContain(text);
      for (const row of rows) expect(row.agent_context,question).not.toContain(text);
    }
  }
});
