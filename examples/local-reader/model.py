# SPDX-License-Identifier: Apache-2.0
"""The private score service uses a fixed, offline question-answering model."""
import hashlib
import json
import math
import os
from pathlib import Path

os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", TOKENIZERS_PARALLELISM="false")

import torch
from safetensors import safe_open
from torch import nn
from transformers import AutoModelForQuestionAnswering, AutoTokenizer


BASE = json.loads(Path(__file__).with_name("base.json").read_text(encoding="utf-8"))
SOURCE = "74296abe4b6c7c1a36debf6d3a9f9195d27bfe83eef0e83489f0f1b19e25dafe"
METADATA = {"format": "atlas-reader-1", "base": BASE["revision"], "curriculum": SOURCE}
RANK = 8


class Update(nn.Module):
    """A low-rank update for a frozen attention projection."""

    def __init__(self, base):
        super().__init__()
        self.base = base
        self.low = nn.Linear(base.in_features, RANK, bias=False)
        self.high = nn.Linear(RANK, base.out_features, bias=False)
        nn.init.kaiming_uniform_(self.low.weight, a=math.sqrt(5))
        nn.init.zeros_(self.high.weight)
        self.drop = nn.Dropout(0.04)

    def forward(self, x):
        return self.base(x) + self.high(self.low(self.drop(x))) * 2

    @torch.no_grad()
    def merge(self):
        self.base.weight.add_(self.high.weight @ self.low.weight, alpha=2)
        return self.base


def replace(model, name, module):
    parent, attr = name.rsplit(".", 1)
    setattr(model.get_submodule(parent), attr, module)


def load_base(folder):
    if not folder.is_dir() or folder.is_symlink() or set(os.listdir(folder)) != {entry["name"] for entry in BASE["files"]}:
        raise ValueError("Use a dedicated directory containing only the pinned base files")
    for entry in BASE["files"]:
        path = folder / entry["name"]
        if path.is_symlink() or not path.is_file() or path.stat().st_size != entry["bytes"]:
            raise ValueError("Missing or unexpected base file " + entry["name"])
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != entry["sha256"]:
                raise ValueError("Unexpected base file digest for " + entry["name"])
    trusted = dict(local_files_only=True, trust_remote_code=False)
    tokenizer = AutoTokenizer.from_pretrained(str(folder.resolve()), use_fast=True, **trusted)
    if not tokenizer.is_fast:
        raise ValueError("The offset-aware tokenizer is required")
    model = AutoModelForQuestionAnswering.from_pretrained(str(folder.resolve()), use_safetensors=True, **trusted)
    model.requires_grad_(False)
    model.qa_outputs.requires_grad_(True)
    for name, layer in list(model.named_modules()):
        if isinstance(layer, nn.Linear) and name.endswith((".attention.self.query_proj", ".attention.self.value_proj")):
            replace(model, name, Update(layer))
    if sum(p.numel() for p in model.parameters() if p.requires_grad) != 296450:
        raise ValueError("Unexpected base model layout")
    return model, tokenizer


def for_serving(folder, weights, device):
    model, tokenizer = load_base(folder)
    trainable = {k: p for k, p in model.named_parameters() if p.requires_grad}
    with safe_open(weights, framework="pt", device="cpu") as data, torch.no_grad():
        if data.metadata() != METADATA or set(data.keys()) != set(trainable):
            raise ValueError("Use an adapter fitted by the matching training recipe")
        for name, param in trainable.items():
            value = data.get_tensor(name)
            if value.shape != param.shape or value.dtype != param.dtype or not torch.isfinite(value).all():
                raise ValueError("Unexpected update tensor")
            param.copy_(value)
    model.to(device).eval()
    for name, layer in list(model.named_modules()):
        if isinstance(layer, Update):
            replace(model, name, layer.merge())
    if device == "cuda":
        model.half()
    return model, tokenizer
