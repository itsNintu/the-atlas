import {expect,test} from "bun:test";
import {Review} from "../src/companion-reader.ts";
import {measureReader,readerReport} from "../scripts/companion-reader-metrics.ts";

test("one unavailable comparison marks a measured run incomplete without hiding its timings",()=>{
  const completed={kind:"account2",ms:20,answered:true};
  const late={kind:"account2",ms:124,answered:false};
  const report=readerReport(120,[completed,late],[completed]);
  expect(report).toEqual({
    wait_ms:120,comparisons:3,unavailable:1,complete:false,
    timings:[{kind:"account2",count:3,unavailable:1,p50_ms:20,p95_ms:124,p99_ms:124,max_ms:124}],
    questions:{comparisons:2,unavailable:1},withdrawals:{comparisons:1,unavailable:0},
  });
  expect(readerReport(120,[completed],[late])).toMatchObject({
    complete:false,questions:{comparisons:1,unavailable:0},withdrawals:{comparisons:1,unavailable:1},
  });
  expect(readerReport(120,[completed]).complete).toBe(true);
  expect(readerReport(120,[],[completed])).toMatchObject({
    complete:false,questions:{comparisons:0,unavailable:0},withdrawals:{comparisons:1,unavailable:0},
  });
  expect(readerReport(120,[])).toMatchObject({complete:false,comparisons:0,unavailable:0,timings:[]});
});

test("a reader exception is measured even when ordinary recall can continue",async()=>{
  const run=measureReader({enabled:()=>true,async score(){throw Error("reader failed");}});
  await expect(run.reader.score({kind:"account",texts:["I wore a coat."],query:"What did I wear?"},()=>true))
    .rejects.toThrow("reader failed");
  const report=readerReport(50,run.samples);
  expect(report).toMatchObject({complete:false,comparisons:1,unavailable:1});
  expect(report.timings).toHaveLength(1);
  expect(report.timings[0]).toMatchObject({kind:"account1",unavailable:1,count:1});
});

test("only usable score arrays count as answers even when the reader vetoes a match",async()=>{
  const invalid=[[],[0,1],[NaN],[201],new Array<number>(1)];
  for (const result of [...invalid,[-200],[0],[200]]) {
    const run=measureReader({enabled:()=>true,async score(){return result;}});
    const review=new Review("Where did I put my coat?",run.reader);
    review.account(["I put my coat by the stairs."],true);
    await review.score(()=>true);
    const usable=!invalid.includes(result);
    expect(review.decision!==undefined).toBe(usable);
    expect(readerReport(500,run.samples)).toMatchObject({
      comparisons:1,unavailable:usable?0:1,complete:usable,
    });
    if (result[0]===-200) expect(review.decision).toBe(-1);
  }
});
