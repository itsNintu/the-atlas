# SPDX-License-Identifier: Apache-2.0
"""Precompute the frozen position projections of the pinned CPU reader."""
from threading import Lock

import torch


class _Projection(torch.nn.Module):
    def __init__(self, values):
        super().__init__()
        self.register_buffer("values", values, persistent=False)

    def forward(self, positions):
        # DeBERTa passes the first 2 * span rows. Use the centered rows of
        # the full projection so that index span still means distance zero.
        length = positions.size(1)
        start = (self.values.size(1) - length) // 2
        return self.values.narrow(1, start, length)


class CpuReader:
    """Own the merged inference model for the lifetime of one serial worker."""

    @torch.inference_mode()
    def __init__(self, model):
        encoder = model.deberta.encoder
        self.layers = [layer.attention.self for layer in encoder.layer]
        self.model = model
        self.lock = Lock()
        self.windows = {}
        self.span = encoder.position_buckets
        if model.training or self.span != 256 or encoder.max_relative_positions != 512 or any(
            not a.share_att_key or not a.relative_attention or a.pos_ebd_size != self.span
            for a in self.layers
        ):
            raise ValueError("Expected the pinned DeBERTa reader in evaluation mode")
        positions = encoder.get_rel_embedding().unsqueeze(0)
        if positions.device.type != "cpu" or positions.shape != (1, 2 * self.span, 768):
            raise ValueError("Expected CPU relative position embeddings")
        for layer in self.layers:
            # Select DeBERTa's separate position branch. Content projections
            # keep their learned weights and still run for every new passage.
            layer.pos_query_proj = _Projection(layer.query_proj(positions)).eval()
            layer.pos_key_proj = _Projection(layer.key_proj(positions)).eval()
            layer.share_att_key = False

    def _window(self, count, width):
        # A CPU matrix product can change rounding when the output width
        # changes. Probe this shape once using only the frozen projections.
        # Keep the full window if no narrower kernel agrees exactly.
        shape = (count, width, torch.get_num_threads())
        if shape in self.windows:
            return self.windows[shape]
        layer = self.layers[0]
        heads = layer.num_attention_heads
        queries = layer.pos_query_proj.values[:, :width]
        query = layer.transpose_for_scores(queries, heads).repeat(count, 1, 1)
        keys = layer.transpose_for_scores(layer.pos_key_proj.values, heads)

        def scores(span):
            positions = keys[:, self.span - span:self.span + span].repeat(count, 1, 1)
            return torch.bmm(query, positions.transpose(1, 2))

        reference = scores(self.span)
        span = max(16, width)
        while span < self.span:
            if torch.equal(scores(span), reference[:, :, self.span - span:self.span + span]):
                break
            span = 1 << span.bit_length()  # Next power of two, up to the original 256.
        self.windows[shape] = span
        return span

    @torch.inference_mode()
    def __call__(self, **batch):
        # At padded width n, the pinned bucket function maps every distance
        # into [1-n, n-1]. No score can use a position outside this window.
        count, width = batch["input_ids"].shape
        if not 1 <= count <= 6 or not 0 < width <= self.span:
            raise ValueError("Unexpected reader input shape")
        with self.lock:
            span = self._window(count, width)
            try:
                for layer in self.layers:
                    layer.pos_ebd_size = span
                return self.model(**batch)
            finally:
                for layer in self.layers:
                    layer.pos_ebd_size = self.span
