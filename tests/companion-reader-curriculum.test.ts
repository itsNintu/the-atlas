import {expect,test} from "bun:test";
import {curriculumFile} from "../examples/local-reader/training/build.ts";
import type {Row} from "../examples/local-reader/training/scenes.ts";

test("reader training uses the pinned synthetic curriculum with whole scenarios held apart",async()=>{
  const {text,summary}=await curriculumFile();
  expect(summary).toEqual({
    questions:7623,comparisons:23197,held:887,heldComparisons:3201,
    sha256:"74296abe4b6c7c1a36debf6d3a9f9195d27bfe83eef0e83489f0f1b19e25dafe",
  });
  const module=await Bun.file(new URL("../examples/local-reader/model.py",import.meta.url)).text();
  expect(module).toContain('SOURCE = "'+summary.sha256+'"');
  const rows=text.trim().split("\n").map(line=>JSON.parse(line) as Row&{held:boolean});
  const clean=(s:string)=>s.normalize("NFKC").trim().toLowerCase();
  for (const read of [(r:Row)=>[r.q],(r:Row)=>[r.group],(r:Row)=>[r.positive,...r.negatives]]) {
    const seen=new Set(rows.filter(r=>!r.held).flatMap(read).map(clean));
    expect(rows.filter(r=>r.held).flatMap(read).map(clean).some(s=>seen.has(s))).toBe(false);
  }
  expect(rows.every(r=>r.positive.includes(r.answer) && r.negatives.length &&
    new Set([r.positive,...r.negatives]).size===r.negatives.length+1)).toBe(true);
});
