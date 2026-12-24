# SPDX-License-Identifier: Apache-2.0
"""Fit a local question/passage scorer on the fixed synthetic curriculum."""
import argparse
import hashlib
import json
import math
import os
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from model import METADATA, SOURCE, load_base

import numpy as np
import torch
from safetensors.torch import save
from torch.nn import functional as F

EPOCHS = 3
QUESTIONS_PER_BATCH = 6
SEED = 427


def curriculum():
    # Only the checked-in generator can supply the examples. This example
    # has no path for fitting on a workspace or feeding back a user's turns.
    source = sys.stdin.buffer.read(8_000_000)
    if hashlib.sha256(source).hexdigest() != SOURCE:
        raise ValueError("Expected the exact output of training/build.ts --emit")
    train, held, batches = [], [], []
    for line in source.splitlines():
        item = json.loads(line)
        target = held if item["held"] else train
        if target is train:
            batches.append(list(range(len(train), len(train) + 1 + len(item["negatives"]))))
        target.append((item["q"], item["positive"], item["answer"]))
        target.extend((item["q"], alternative, "") for alternative in item["negatives"])
    return train, held, batches


def encode(tokenizer, examples, device):
    questions, passages, answers = zip(*examples)
    tokens = tokenizer(list(questions), list(passages), padding=True, truncation=False,
                       return_offsets_mapping=True, return_tensors="pt")
    if tokens.input_ids.shape[1] > 200:
        raise ValueError("Unexpected length in training data")
    spans = tokens.pop("offset_mapping").numpy()
    mask = torch.tensor([[s == 1 for s in tokens.sequence_ids(i)] for i in range(len(examples))])
    labels = np.zeros((len(examples), 2), dtype=np.int64)
    for i, answer in enumerate(answers):
        if answer:
            begin = passages[i].index(answer)
            end = begin + len(answer)
            points = np.flatnonzero((spans[i,:,0] < end) & (spans[i,:,1] > begin) & mask[i].numpy())
            if not 0 < len(points) <= 31:
                raise ValueError("Answer lies outside the candidate span")
            labels[i] = points[0], points[-1]
    return tokens.to(device), mask.to(device), torch.as_tensor(labels, device=device)


def forward(model, data, ids):
    tokens, passage, labels = data
    size = int(tokens["attention_mask"][ids].sum(dim=1).max().item())
    inputs = {k: v[ids,:size] for k, v in tokens.items()}
    pred = model(**inputs)
    start, end = pred.start_logits.float(), pred.end_logits.float()
    mask = passage[ids,:size]
    # Compare the best contiguous answer of up to 31 tokens with the
    # no-answer position at token zero. Never select the question itself.
    legal = torch.tril(torch.triu(torch.ones((size, size), dtype=torch.bool, device=mask.device)), diagonal=30)
    legal = mask[:,:,None] & mask[:,None,:] & legal
    span = (start.unsqueeze(2) + end.unsqueeze(1)).masked_fill(~legal, -1e4)
    margin = span.amax(dim=(1, 2)) - (start + end)[:,0]
    return start, end, labels[ids], margin


def objective(start, end, labels, margin):
    # Supervise exact spans, absolute abstention, and the gap to near misses.
    span = (F.cross_entropy(start, labels[:,0]) + F.cross_entropy(end, labels[:,1])) / 2
    positive = (labels[:,0] > 0).float()
    absolute = F.binary_cross_entropy_with_logits(margin * .35, .98 * positive + .01)
    triples = margin.view(-1, 3)
    gap = F.softplus((3.0 + triples[:,1:] - triples[:,:1]) * .35)
    ranking = (gap * positive[::3,None]).mean()
    return span + .8 * (absolute + ranking)


@torch.inference_mode()
def report(model, valid, examples, gpu, epoch):
    model.eval()
    scores = []
    for i in range(0, len(examples), 36):
        with torch.autocast("cuda", dtype=torch.float16, enabled=gpu):
            *_, margin = forward(model, valid, slice(i, i+36))
        scores.extend(margin.cpu().tolist())
    by_question = {}
    for (question, _, answer), score in zip(examples, scores, strict=True):
        if not math.isfinite(score):
            raise ValueError("Non-finite validation score")
        by_question.setdefault(question, []).append((score, bool(answer)))
    correct = sum(max(rows, key=lambda r: r[0])[1] for rows in by_question.values())
    print(json.dumps(dict(epoch=epoch, held_questions=len(by_question), ranked_first=correct)), flush=True)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--base", type=Path, required=True)
    cli.add_argument("--output", type=Path, required=True)
    cli.add_argument("--device", choices=("cpu", "cuda"), required=True)
    args = cli.parse_args()
    if args.output.exists() or args.output.is_symlink() or not args.output.parent.is_dir():
        cli.error("Use a new output filename in an existing directory")
    train, held, batches = curriculum()
    random.seed(SEED)
    torch.manual_seed(SEED)
    np.random.seed(SEED)
    gpu = args.device == "cuda"
    model, tokenizer = load_base(args.base)
    model.to(args.device)
    params = [p for p in model.parameters() if p.requires_grad]
    valid = encode(tokenizer, held, args.device)
    report(model, valid, held, gpu, 0)
    training = encode(tokenizer, train, args.device)

    optimizer = torch.optim.AdamW(params, lr=.00008, weight_decay=.01, betas=(.9, .99), eps=1e-6)
    steps = math.ceil(len(batches) / QUESTIONS_PER_BATCH) * EPOCHS
    warm = max(1, int(.07 * steps))

    def learning_rate(i):
        factor = i / warm if i < warm else .5 + .5 * math.cos(math.pi * (i-warm) / (steps-warm))
        return .12 + .88 * factor

    # Index by planned batch, including a step skipped by the gradient
    # scaler. This keeps the schedule independent of hardware overflow.
    step = 0
    scaler = torch.amp.GradScaler("cuda", enabled=gpu)
    for epoch in range(1, EPOCHS + 1):
        random.shuffle(batches)
        model.train()
        for index in range(0, len(batches), QUESTIONS_PER_BATCH):
            window = batches[index:index + QUESTIONS_PER_BATCH]
            samples = [g[:1] + (random.sample(g[1:], 2) if len(g) > 2 else random.choices(g[1:], k=2))
                       for g in window]
            ids = torch.tensor(samples, dtype=torch.long, device=args.device).flatten()
            optimizer.param_groups[0]["lr"] = .00008 * learning_rate(step)
            step += 1
            optimizer.zero_grad(set_to_none=True)
            with torch.autocast("cuda", dtype=torch.float16, enabled=gpu):
                loss = objective(*forward(model, training, ids))
            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(params, 1)
            scaler.step(optimizer)
            scaler.update()
        report(model, valid, held, gpu, epoch)
    weights = {k: p.detach().cpu() for k, p in model.named_parameters() if p.requires_grad}
    payload = save(weights, metadata=METADATA)
    with os.fdopen(os.open(args.output, os.O_CREAT | os.O_WRONLY | os.O_EXCL, 0o600), "wb") as out:
        out.write(payload)
    print(json.dumps(dict(adapter_bytes=len(payload), sha256=hashlib.sha256(payload).hexdigest())))


if __name__ == "__main__":
    main()
