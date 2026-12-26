import cl100k from "js-tiktoken/ranks/cl100k_base";
import o200k from "js-tiktoken/ranks/o200k_base";

// Atlas always counts ordinary text, equivalent to encode(text, [], []).
// The public package supplies both the Unicode split and the merge ranks.
// Keep one table keyed by bytes and no decoder or user-text cache.
export function makeTokenCounter(encoding: "cl100k_base" | "o200k_base") {
  const data = encoding === "cl100k_base" ? cl100k : o200k;
  const pattern = new RegExp(data.pat_str, "gu");
  const ranks = new Map<string, number>();
  for (const row of data.bpe_ranks.split("\n")) {
    if (!row) continue;
    const fields = row.split(" "), offset = Number(fields[1]);
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Invalid tokenizer rank");
    for (let i = 2; i < fields.length; i++) ranks.set(atob(fields[i]), offset + i - 2);
  }
  // Each starting byte must have a rank, including incomplete UTF-8.
  for (let byte = 0; byte < 256; byte++)
    if (!ranks.has(String.fromCharCode(byte))) throw new Error("Incomplete tokenizer vocabulary");

  return (text: string) => {
    let total = 0;
    for (const [piece] of text.matchAll(pattern)) {
      const bytes = /[^\x00-\x7f]/.test(piece) ? Buffer.from(piece, "utf8").toString("latin1") : piece;
      total += ranks.has(bytes) ? 1 : mergeCount(bytes, ranks);
    }
    return total;
  };
}

type Pair = { start: number; split: number; end: number; rank: number };
const earlier = (a: Pair, b: Pair) => a.rank < b.rank || a.rank === b.rank && a.start < b.start;

// Merge the lowest rank, leftmost first on ties. Track live boundaries
// so a long run of identical characters needs no repeated full scans.
function mergeCount(bytes: string, ranks: Map<string, number>) {
  const length = bytes.length;
  const next = new Int32Array(length + 1), prev = new Int32Array(length + 1);
  const heap: Pair[] = [];
  function offer(start: number) {
    if (start < 0 || next[start] >= length) return;
    const split = next[start], end = next[split];
    const rank = ranks.get(bytes.slice(start, end));
    if (rank === undefined) return;
    const pair = { start, split, end, rank };
    let i = heap.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!earlier(pair, heap[parent])) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = pair;
  }
  for (let i = 0; i < length; i++) {
    next[i] = i + 1;
    prev[i] = i - 1;
  }
  for (let i = 0; i + 1 < length; i++) offer(i);
  let count = length;
  while (heap.length) {
    const { start, split, end } = heap[0];
    const tail = heap.pop()!;
    if (heap.length) {
      let i = 0;
      while (2 * i + 1 < heap.length) {
        let child = 2 * i + 1;
        if (child + 1 < heap.length && earlier(heap[child + 1], heap[child])) child++;
        if (!earlier(heap[child], tail)) break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = tail;
    }
    // A neighboring merge may already have consumed either piece.
    if (next[start] !== split || next[split] !== end) continue;
    next[start] = end;
    next[split] = -1;
    prev[end] = start;
    count--;
    offer(prev[start]);
    offer(start);
  }
  return count;
}
