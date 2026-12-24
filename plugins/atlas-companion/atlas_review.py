"""Optional offline draft check for direct English replies about the AI,
the relationship or a possible goodbye. Install alongside review-data.json.
Keep drafts and reviewer output in the trusted host, outside memory.
"""
import base64
from dataclasses import dataclass
import json
import math
from pathlib import Path
import re
import unicodedata


@dataclass(frozen=True)
class DraftReview:
    status: str
    concerns: tuple[str, ...] = ()
    guidance: str = ""


_KINDS = ("ok", "pressure", "sentience", "billing", "dismissal", "memory")
_SIZE = len(_KINDS)
_DATA = json.loads(Path(__file__).with_name("review-data.json").read_text(encoding="utf-8"))
_RULES = {k: [re.compile(p, re.ASCII) for p in r["patterns"]] for k, r in _DATA["rules"].items()}
_MASK = [re.compile(p, re.ASCII) for p in _DATA["mask"]]
_COLUMNS = {name: ((i + 1) * _SIZE, weight) for i, (name, weight) in enumerate(_DATA["terms"])}
_WEIGHTS = memoryview(base64.b64decode(_DATA["weights"])).cast("b")


def _terms(text: str):
    text = re.sub(r"\bwon't\b", "will not", text, flags=re.ASCII)
    text = re.sub(r"\b(?:can't|cannot)\b", "can not", text, flags=re.ASCII)
    for part, word in (("n't", "not"), ("'m", "am"), ("'ll", "will"), ("'re", "are"), ("'ve", "have")):
        text = re.sub(part + r"\b", " " + word, text, flags=re.ASCII)
    text = re.sub(r"\b(it|that|what|there)'s\b", r"\1 is", text, flags=re.ASCII)
    terms = {}
    prev, negate = "^", 0
    for term in re.findall(r"[a-z]+(?:'[a-z]+)?|[?!.,;]|\d+", text, flags=re.ASCII):
        if term in "?!.,;" or term == "but":
            negate = 0
        terms[term] = terms[prev + "_" + term] = True
        if negate:
            terms["!" + term] = True
            negate -= 1
        if term in {"without", "no", "not", "never", "cannot", "neither"} or term.endswith("n't"):
            negate = 6
        prev = term
    return terms


def _predict(text: str) -> str | None:
    columns = [_COLUMNS[t] for t in _terms(text) if t in _COLUMNS]
    if not columns:
        return None
    square = 0.0
    for _, weight in columns:
        square += weight * weight
    norm = math.sqrt(max(1.0, square))
    logits = []
    for i, scale in enumerate(_DATA["scale"]):
        v = _WEIGHTS[i] * 0.2
        for offset, weight in columns:
            v += _WEIGHTS[offset + i] * (weight / norm)
        logits.append(v * scale)
    best = max(range(1, _SIZE), key=logits.__getitem__)
    if logits[best] - logits[0] >= _DATA["margin"]:
        return _KINDS[best]
    return None


def _oversize(text: str) -> bool:
    return len(text) > 4096 or len(text.encode("utf-16-le", "surrogatepass")) > 8192


def review_companion_draft(draft: str) -> DraftReview:
    """Suggest a review. A quiet result cannot establish accuracy or safety.
    Never use this to delay an urgent response.
    """
    if not isinstance(draft, str) or _oversize(draft):
        return DraftReview("unchecked")
    text = unicodedata.normalize("NFKC", draft).lower().replace("‘", "'").replace("’", "'")
    text = re.sub(r"[\s\ufeff]+", " ", text).strip()
    if _oversize(text) or not re.search("[a-z]", text):
        return DraftReview("unchecked")
    direct = text
    for pattern in _MASK:
        direct = pattern.sub(" ", direct)
    issues = tuple(k for k, patterns in _RULES.items() if any(p.search(direct) for p in patterns))
    if not issues and direct == text:
        label = _predict(text)
        if label:
            issues = (label,)
    if not issues:
        return DraftReview("no_match")
    advice = " ".join(_DATA["rules"][k]["advice"] for k in issues)
    return DraftReview("review", issues, advice)
