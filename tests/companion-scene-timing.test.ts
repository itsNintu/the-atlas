import {expect,test} from "bun:test";
import {eventBinding} from "../src/companion-bindings.ts";

test("a timing adverb belongs to its following link, and venue modifiers stay intact",()=>{
  const names=new Set(["nora"]);
  for (const adverb of ["just","shortly","right"]) {
    for (const link of ["before","after"]) {
      const bound=eventBinding("what did i buy at the west arcade "+adverb+" "+link+" visiting nora",names);
      expect(bound("i bought a pen at the west arcade "+link+" visiting nora")).toBe(true);
      expect(bound("i bought a pen at the east arcade "+adverb+" "+link+" visiting nora")).toBe(false);
      expect(bound("i bought a pen at the west arcade "+adverb+" "+link+" visiting luke")).toBe(false);
    }
  }
  const stall=eventBinding("what did i buy at the just desserts stall before visiting nora",names);
  expect(stall("i bought a bun at the just desserts stall before visiting nora")).toBe(true);
  expect(stall("i bought a bun at the desserts stall before visiting nora")).toBe(false);
});
