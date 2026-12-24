# SPDX-License-Identifier: Apache-2.0
"""Optional, fixed-shape CUDA graphs for the serial DeBERTa reader."""

from types import SimpleNamespace

import torch


class _Shape:
    def __init__(self, model, count, width, stream):
        self.width = width
        self.count = count
        self.inputs = torch.zeros((3, count, width), dtype=torch.int64, device="cuda")
        ids, types, mask = self.inputs.unbind()
        ids.fill_(1)
        mask.fill_(1)
        # The pinned encoder copies a host scalar while bucketing distances.
        # A square attention matrix has the same relative positions for all
        # texts of this padded width. Precompute them outside capture.
        encoder = model.deberta.encoder
        self.positions = encoder.get_rel_pos(ids.unsqueeze(-1))

        def prepare(_, args, kwargs):
            return args, {**kwargs, "relative_pos": self.positions}

        hook = encoder.register_forward_pre_hook(prepare, with_kwargs=True)
        try:
            options = dict(input_ids=ids, token_type_ids=types, attention_mask=mask)
            for _ in range(3):
                reference = model(**options)
            self.graph = torch.cuda.CUDAGraph()
            with torch.cuda.graph(self.graph, stream=stream):
                result = model(**options)
                self.output = torch.stack((result.start_logits, result.end_logits))
            self.graph.replay()
            expected = torch.stack((reference.start_logits, reference.end_logits))
            if not torch.allclose(expected, self.output):
                raise RuntimeError("Unexpected CUDA graph output during warmup")
            self.inputs.zero_()
            self.output.zero_()
        finally:
            hook.remove()

    def score(self, batch):
        length = batch["input_ids"].size(1)
        try:
            for slot, key in enumerate(("input_ids", "token_type_ids", "attention_mask")):
                self.inputs[slot, :, :length].copy_(batch[key])
            self.graph.replay()
            # Return detached host data before reusing a buffer. Only
            # positions from the actual tokenized pair are ever scored.
            start, end = self.output[:, :, :length].float().cpu().unbind()
            return SimpleNamespace(start_logits=start, end_logits=end)
        finally:
            # Each subsequent pair has fresh tokens, type IDs and attention
            # mask, even if it is shorter or the previous request failed.
            self.inputs.zero_()
            self.output.zero_()


class GraphReader:
    """One worker, one request at a time, no graph capture on user input."""

    @torch.inference_mode()
    def __init__(self, model, tokenizer):
        if model.training or tokenizer.padding_side != "right" or tokenizer.pad_token_id != 0:
            raise ValueError("Expected the pinned model in evaluation mode with zero right padding")
        self.model = model
        stream = torch.cuda.Stream()
        stream.wait_stream(torch.cuda.current_stream())
        with torch.cuda.stream(stream):
            self.shapes = [_Shape(model, n, width, stream)
                           for width in (64, 96) for n in range(1, 7)]
        torch.cuda.current_stream().wait_stream(stream)

    @torch.inference_mode()
    def __call__(self, **batch):
        count, length = batch["input_ids"].shape
        for shape in self.shapes:
            if count == shape.count and length <= shape.width:
                return shape.score(batch)
        # Long pairs still run on the same device with the same weights.
        return self.model(**batch)
