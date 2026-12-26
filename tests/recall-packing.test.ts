import { expect, test } from "bun:test";
import { getEncoding } from "js-tiktoken";
import { RecallPacket } from "../src/recall-packing.ts";

for (const encoding of ["cl100k_base", "o200k_base"] as const) {
  test(`incremental packing agrees with exact whole-prefix admission in ${encoding}`, async () => {
    const tokenizer = getEncoding(encoding);
    const count = (s: string) => tokenizer.encode(s, [], []).length;
    const starts = ["I", "Ari", "9", "中文", "人", "É", "ไทย", "Катя", "ب", "\u0301", "👩‍💻", "\ud800", "/", " /", "\r", "\n", "    ", "?", "<|endoftext|>"];
    const tails = ["", "x", "  ", "\r\n \n", "\u00a0", "!//", "\u2028", "44", "🧭", "\udfff", "e\u0301", " (2026-01-01)"];
    // Exercise merges in both directions and short records following rejected
    // oversized ones. Vary budgets at every possible token boundary.
    for (let budget = 0; budget <= 112; budget++) {
      const packet = new RecallPacket(budget, async s => count(s));
      let expected = "";
      for (let i = 0; i < starts.length; i++) {
        const line = starts[(budget + i) % starts.length] +
          (i % 2 ? " | likes | tea" : i % 3 ? "💭" : " | long | " + "b".repeat(110)) +
          tails[(i + budget * 5) % tails.length];
        const next = expected ? expected + "\n" + line : line;
        const fits = count(next) <= budget;
        expect(await packet.append(line)).toBe(fits);
        if (fits) expected = next;
        expect(packet.text).toBe(expected);
      }
      expect(packet.tokens).toBe(count(expected));
    }
  }, 15_000);
}
