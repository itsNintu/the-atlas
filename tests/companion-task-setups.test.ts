import {expect,test} from "bun:test";
import {readExperience,readTurn,responseTurn} from "../src/companion-cues.ts";
import {companionFixture} from "./companion-fixture.ts";

test("a specific practical use can resolve an ambiguous opening for this reply",async()=>{
  const f=companionFixture();
  try {
    for (const [query,cue] of [
      ["I'm feeling a little lost in this workbook. How can I lock the last column?","vulnerability"],
      ["I'm afraid this dispenser has run out of ink. Which cartridge fits it?","anxiety"],
      ["I'm afraid the binder is out of staples already. Which refill fits the lower slot?","anxiety"],
      ["I hate seeing these old curtains. What matches pale green walls?","aversion"],
      ["I'm curious about these two dots under the key.","curiosity"],
      ["I wonder why the pipes run above the doorway.","curiosity"],
      ["I need a hand getting the gate unlocked. What should I ask the front desk for?"],
      ["I get “not available” when I try to save the invoice. What should I test next?"],
      ["The rack holds six trays. How many bowls should I order at 3 per tray for 6 trays?"],
      ["I want a field recording, no advice segments or background music. Which keywords work?"],
    ] as const) {
      const packet=await f.recall(query);
      expect(packet.companion!.response.posture,query).toBe("task");
      expect(packet.agent_context,query).toBe("");
      expect(responseTurn(query),query).toMatchObject({intent:"ordinary",direct:true,cues:[]});
      if (cue) {
        expect(readTurn(query).cues,query).toContain(cue);
        expect(readExperience(query,"user","wren").cues,query).toContain(cue);
      }
    }
  } finally { f.store.close(); }
});

test("a nearby task cannot set aside a personal disclosure or independent request",()=>{
  for (const [query,cue] of [
    ["I feel lost in this world. How can I hide the headings?","vulnerability"],
    ["I'm lost in this workbook and I'm lonely. How can I lock the last column?","vulnerability"],
    ["I’m afraid the patient is out of time. Which card fits the slot?","anxiety"],
    ["I’m afraid the dog has run out of medicine again. Which shop takes cards?","anxiety"],
    ["I can’t stand looking at myself. What pairs best with lavender?","aversion"],
    ["I wonder if anyone cares about the people in the dorm.","curiosity"],
    ["I’m curious about that portrait in the hallway.","curiosity"],
  ] as const) expect(responseTurn(query).cues,query).toContain(cue);
  for (const [query,intent] of [
    ["I keep seeing “goodbye” when I close my eyes. What should I check first?","advice"],
    ["I need help leaving the marriage. What should I ask the office for?","advice"],
    ["How many ideas should I share with him at 4 per day for 2 weeks?","advice"],
    ["I want a field recording, no advice please. Which keywords work?","listen"],
    ["I want a recording, no advice on this or music. What search words work?","listen"],
    ["I feel lost in this editor. Please listen. How can I hide the headings?","listen"],
    ["I'm lost in this editor. How can I hide the headings? Don't save this.","control"],
    ["I hate seeing these old curtains. What do you think of my choice?","opinion"],
  ] as const) expect(responseTurn(query).intent,query).toBe(intent);
  expect(responseTurn("I’m grieving. How can I hide the headings?"))
    .toMatchObject({cues:["grief"],intent:"advice",practical_help:true});
});
