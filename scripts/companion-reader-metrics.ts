import assert from "node:assert/strict";
import {type Reader,validReaderScores} from "../src/companion-reader.ts";

// Each sample is a complete call. Preserve the first invocation, including
// warm-up, and use nearest rank for the tail of a small set of readings.
export function timings(times:readonly number[]) {
  assert(times.length && times.every(v=>Number.isFinite(v) && v>=0));
  const sorted=[...times].sort((a,b)=>a-b);
  const p=(f:number)=>Number(sorted[Math.ceil(f*sorted.length)-1].toFixed(3));
  return {count:times.length,p50_ms:p(.50),p95_ms:p(.95),p99_ms:p(.99),max_ms:p(1)};
}

type Sample={kind:string;ms:number;answered:boolean};

// Record attempted comparisons even when the connection fails. The
// service can still return its ordinary answer after a reader failure.
export function measureReader(local:Reader) {
  const samples:Sample[]=[];
  const reader:Reader={enabled:local.enabled,async score(request,authorize) {
    const start=performance.now();
    let answered=false;
    try {
      const result=await local.score(request,authorize);
      answered=validReaderScores(request,result);
      return result;
    } finally {
      samples.push({kind:request.kind+request.texts.length,ms:performance.now()-start,answered});
    }
  }};
  return {reader,samples};
}

export function readerCounts(samples:readonly Sample[]) {
  return {comparisons:samples.length,unavailable:samples.filter(s=>!s.answered).length};
}

// Keep combined timings for existing reports. Only comparisons in the
// original questions can contribute to the timed beforeTurn measurements.
// A withdrawal probe alone cannot establish that the timed run used a reader.
export function readerReport(wait_ms:number, questions:readonly Sample[], withdrawals?:readonly Sample[]) {
  const all=withdrawals ? [...questions,...withdrawals] : questions;
  const {comparisons,unavailable}=readerCounts(all);
  const perSize=Array.from(Map.groupBy(all,s=>s.kind),([kind,items])=>({
    kind,unavailable:readerCounts(items).unavailable,...timings(items.map(s=>s.ms)),
  }));
  return {wait_ms,comparisons,unavailable,complete:questions.length>0 && unavailable===0,timings:perSize,
    ...(withdrawals ? {questions:readerCounts(questions),withdrawals:readerCounts(withdrawals)} : {})};
}
