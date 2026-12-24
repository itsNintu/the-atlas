# SPDX-License-Identifier: Apache-2.0
"""Score one short question against up to three passages or six proposal titles."""
import argparse
import json
import math
import os
import signal
import socket
import stat
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from model import for_serving

import torch

MAX_BYTES = 12_288


def request(line):
    if not line.endswith(b"\n") or len(line) > MAX_BYTES:
        return
    body = json.loads(line)
    if type(body) is not dict or set(body) != {"kind", "query", "texts"}:
        return
    kind, question, texts = body["kind"], body["query"], body["texts"]
    if kind not in ("account", "topics") or type(question) is not str or not 0 < len(question) <= 600:
        return
    size, count = (1000, 3) if kind == "account" else (240, 6)
    if type(texts) is not list or not 0 < len(texts) <= count:
        return
    if any(type(text) is not str or not 0 < len(text) <= size for text in texts):
        return
    return question, texts if kind == "account" else ["The proposal is " + title + "." for title in texts]


@torch.inference_mode()
def compare(model, tokenizer, device, question, passages):
    batch = tokenizer([question]*len(passages), passages, return_tensors="pt", padding=True, truncation=False)
    if batch.input_ids.shape[-1] > 240:
        return
    spans = [[j for j, k in enumerate(batch.sequence_ids(i)) if k == 1] for i in range(len(passages))]
    if not all(spans):
        return
    prediction = model(**batch.to(device))
    starts = prediction.start_logits.float().cpu().tolist()
    ends = prediction.end_logits.float().cpu().tolist()
    scores = []
    for start, end, positions in zip(starts, ends, spans, strict=True):
        # Difference from the model's no-answer alternative. Return only
        # the margin. No token indices or generated text leave this process.
        best = max(start[j] + max(end[j:min(positions[-1]+1, j+31)]) for j in positions)
        margin = best - start[0] - end[0]
        if not math.isfinite(margin) or abs(margin) > 200:
            return
        scores.append(round(margin, 3))
    return scores


def respond(connection, model, tokenizer, device):
    _, uid, _ = struct.unpack("3i", connection.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
    if uid != os.getuid():
        return
    connection.settimeout(.15)
    with connection.makefile("rb") as incoming:
        item = request(incoming.readline(MAX_BYTES + 1))
    if item:
        result = compare(model, tokenizer, device, *item)
        connection.sendall(json.dumps(result).encode() + b"\n")


def private_folder(address):
    if not address.is_absolute() or len(os.fsencode(address)) > 103 or address.parent.resolve() != address.parent:
        raise ValueError("Choose a short absolute socket path under a private directory")
    info = address.parent.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError("The socket directory must be private and owned by this user")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--base", type=Path, required=True)
    cli.add_argument("--weights", type=Path, required=True)
    cli.add_argument("--socket", type=Path, required=True)
    cli.add_argument("--device", choices=("cuda", "cpu"), required=True)
    cli.add_argument("--cuda-graphs", action="store_true", help="Precompute common batch shapes on CUDA")
    args = cli.parse_args()
    if args.cuda_graphs and args.device != "cuda":
        cli.error("--cuda-graphs needs --device cuda")
    if sys.platform != "linux" or not hasattr(socket, "SO_PEERCRED"):
        cli.error("This example requires Linux Unix peer credentials")
    address = args.socket
    private_folder(address)
    os.umask(0o077)
    stopping = False

    def stop(*_):
        nonlocal stopping
        stopping = True

    # Refuse an occupied path. An unrelated listener or file is never removed.
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as server:
        server.bind(str(address))
        serial = address.lstat().st_ino
        try:
            os.chmod(address, 0o600)
            signal.signal(signal.SIGINT, stop)
            signal.signal(signal.SIGTERM, stop)
            model, tokenizer = for_serving(args.base, args.weights, args.device)
            if args.device == "cpu":
                from cpu_reader import CpuReader
                model = CpuReader(model)
            elif args.cuda_graphs:
                from graphs import GraphReader
                model = GraphReader(model, tokenizer)
            for n in (1, 2, 3, 6, 1):
                compare(model, tokenizer, args.device, "What did we paint on the gate?",
                        ["We painted a pair of sparrows." * (1+i) for i in range(n)])
            if stopping:
                return
            # ML runtimes have worker threads. Poll so that a signal delivered
            # to a worker can also be handled by the main Python thread.
            server.settimeout(.25)
            server.listen(3)
            print("Local reader listening", args.device, flush=True)
            while not stopping:
                try:
                    connection, _ = server.accept()
                except TimeoutError:
                    continue
                with connection:
                    if stopping:
                        break
                    try:
                        respond(connection, model, tokenizer, args.device)
                    except Exception:
                        # Malformed frames, model errors and expired callers
                        # close without logging a request or supplying a score.
                        continue
        finally:
            if address.is_socket() and address.lstat().st_ino == serial:
                address.unlink()


if __name__ == "__main__":
    main()
