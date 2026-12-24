import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { readExperience, responseTurn } from "../src/companion-cues.ts";
import { companionFixture } from "./companion-fixture.ts";

test("the object of a polite request can make it an ordinary task",async()=>{
  const f=companionFixture();
  try {
    for (const query of [
      "I’m afraid that’s a lowercase L after the seven in the product code.",
      "I'm afraid that is a capital P, not a nine.",
      "I’m glad to check the proofs. Please send the link.",
      "I trust you received the invoice.",
      "Let's make up a sport that combines chess with climbing.",
      "I need some space around the title on my webpage. Is that margin or padding in CSS?",
      "I need space between paragraphs.",
      "Alphabetise good grief, good luck and goodbye.",
      "Please sort good night, thank you, sorry and goodbye.",
      "I'm sorry but why on earth is there a silent letter in 'debt'?",
      "Sorry, what’s the difference between hemp and linen?",
      "Do you think a litre of water or a litre of cooking oil weighs more at room temperature?",
      "Which do you think is heavier, gold or silver?",
      "How much do you think the tickets cost?",
      "I hope the package includes the wall screws. Can you check the parts list?",
      "I hope the kit comes with a charger.",
      "Would you mind listening to the rhythm of this line in your head and marking the stresses?",
      "I need someone to listen to the recording for a hum.",
    ] as const) {
      expect(readExperience(query,"user","wren"),query).toMatchObject({intent:"ordinary",cues:[],reported:[]});
      const packet=await f.recall(query);
      expect(packet.companion!.response.posture,query).toBe("task");
      expect(packet.agent_context,query).toBe("");
    }
  } finally { f.store.close(); }
});

test("an independent disclosure cannot turn a courtesy into evidence of the same feeling",()=>{
  for (const role of ["user","assistant"] as const)
    for (const [aside,disclosure,cue] of [
      ["I'm afraid that's a typo.","I'm afraid of being forgotten.","anxiety"],
      ["I'm happy to verify it.","I’m happy about the news.","joy"],
      ["I hope this fits in the box.","I hope tomorrow is kinder.","hope"],
      ["I trust you received it.","I trust you.","trust"],
    ] as const) {
      const content=aside+" "+disclosure;
      const accepted=(object:string)=>companionEpisodeAllowed({
        kind:"episode",subject:"Speaker",predicate:"shared_experience",scope:"agent:wren",object_entity:false,object,
      },{content,role,agent_id:"wren",author_id:role==="user"?"alex":"agent:wren"});
      expect(readExperience(aside,role,"wren").cues,aside).toEqual([]);
      expect(readExperience(content,role,"wren").cues,content).toEqual([cue]);
      expect(accepted(aside),aside).toBe(false);
      expect(accepted(disclosure),disclosure).toBe(true);
    }
});

test("practical wording preserves genuine personal requests and explicit opinions",()=>{
  for(const [query,intent] of [
    ["I need space between the two of us.","control"],
    ["I need some space around that topic.","control"],
    ["I need space after those hurtful words.","control"],
    ["I need space above the caption. Don't save this.","control"],
    ["Sort Monday, Wednesday and goodbye. I’m not safe.","distress"],
    ["Alphabetize hi and goodbye. Goodnight!","parting"],
    ["Do you think it costs more, and could you just listen?","listen"],
    ["Would you mind listening to my side of the story?","listen"],
    ["Would you mind listening to my story about music?","listen"],
    ["How do you feel about shared tool libraries?","opinion"],
    ["What do you think about buying our tools secondhand?","opinion"],
    ["Which file format would you choose?","opinion"],
    ["Do you think admission should cost more?","opinion"],
    ["Do you think the price is fair?","opinion"],
    ["I need space above the title. Will you remember me next year?","reflect"],
  ] as const) expect(responseTurn(query).intent,query).toBe(intent);
  for(const [query,cue] of [
    ["I'm afraid I'll need a transplant by Friday.","anxiety"],
    ["I'm sorry I let you down.","apology"],
    ["Let's make up and start over.","repair"],
    ["I hope the plan includes me.","hope"],
    ["I trust you with this.","trust"],
  ] as const) expect(responseTurn(query).cues,query).toContain(cue);
  expect(responseTurn("My father died. Could you check the wording of the obituary?"))
    .toMatchObject({cues:["grief"],intent:"advice",practical_help:true});
});
