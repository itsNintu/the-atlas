# SPDX-License-Identifier: Apache-2.0
"""Compare CPU scores with the original frozen model on synthetic pairs."""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from serve import compare, for_serving
from cpu_reader import CpuReader

import torch


@torch.inference_mode()
def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--base", type=Path, required=True)
    cli.add_argument("--weights", type=Path, required=True)
    args = cli.parse_args()
    model, tokenizer = for_serving(args.base, args.weights, "cpu")

    # Check both signs of the relative distance at every allowed width.
    encoder = model.deberta.encoder
    for width in range(1, 241):
        distances = encoder.get_rel_pos(torch.zeros(1, width, 1))
        if distances.abs().max().item() >= width:
            raise RuntimeError("A relative distance exceeds the centered window")

    question = "How did we mark the trail?"
    marker = "We painted a pair of sparrows on a gate."
    options = ("red markers", "more maps", "a bridge", "trail maps in Braille", "a fence", "new benches")
    titles = [f"The proposal is {title}." for title in options]
    # One token per copy of "map " with the pinned tokenizer, plus ten
    # question and special tokens. Exercise both sides of the length limit.
    pairs = [["map " * 230, marker], [marker], titles[:4], titles[:5],
             ["map " * 119, "map " * 118, marker], titles, [marker]]

    def run(reader):
        logits = []

        def capture(**batch):
            result = reader(**batch)
            logits.append(torch.stack((result.start_logits, result.end_logits)))
            return result

        scores = [compare(capture, tokenizer, "cpu", question, texts) for texts in pairs]
        # A one-token question and three special tokens let us test
        # padded batches around the 16-token minimum. At 57 tokens some
        # CPU kernels need more than one wider window to match exactly.
        for width in (15, 16, 17, 57):
            texts = ["map " * (width - 4), "map"]
            scores.append(compare(capture, tokenizer, "cpu", "map", texts))
            if logits[-1].size(-1) != width:
                raise RuntimeError("Unexpected padded width in the position window check")
        scores.append(compare(capture, tokenizer, "cpu", "map", ["map"]))
        if any(score is None for score in scores) or (logits[0].size(-1), logits[-1].size(-1)) != (240, 5):
            raise RuntimeError("Expected a score for each allowed batch")
        rejected = compare(capture, tokenizer, "cpu", question, ["map " * 231])
        if rejected is not None or len(logits) != len(scores):
            raise RuntimeError("A 241-token pair must be rejected before inference")
        return scores, logits

    reference, baseline = run(model)
    reader = CpuReader(model)
    rows = []

    def record_window(_module, _inputs, projection):
        rows.append(projection.size(1))

    hook = reader.layers[0].pos_query_proj.register_forward_hook(record_window)
    try:
        scores, optimized = run(reader)
    finally:
        hook.remove()
    threads = torch.get_num_threads()
    for pair, length in zip(baseline, rows, strict=True):
        count, width = pair.shape[1:]
        span = reader.windows[count, width, threads]
        if not max(16, width) <= span <= reader.span or length != 2 * span:
            raise RuntimeError("Unexpected number of projected position rows")
    if scores != reference:
        raise RuntimeError("CPU answer margins changed")
    for before, after in zip(baseline, optimized, strict=True):
        torch.testing.assert_close(before, after, rtol=0, atol=0)
    print("CPU scores matched for all six batch sizes and the token limit")


if __name__ == "__main__":
    main()
