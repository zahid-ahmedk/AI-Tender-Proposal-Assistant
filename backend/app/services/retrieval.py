"""Finds the evidence passages most likely to answer a requirement. Plain keyword scoring (BM25 style): no
embeddings, no network, deterministic. The model only ever sees what this returns, so a wrong miss here means
'no evidence found', which sends the requirement to a person rather than guessing."""
import math
import re
from collections import Counter

from app.services.prompts import PromptBlock

_WORD = re.compile(r"[a-z0-9][a-z0-9\-]{2,}")
_STOP = frozenset("""the and for with that this shall must will are was were been being have has had not any all
can may should would could from into onto upon than then them their there these those which who whom whose what when
where while also such other each per via its our your you they his her out but one two include including provide
provided providing ensure required requirement requirements contractor bidder tenderer supplier party parties
agreement contract work works services service""".split())
K1, B = 1.4, 0.75


def tokens(text: str) -> list[str]:
    out = []
    for w in _WORD.findall(text.lower()):
        if w in _STOP:
            continue
        out.append(w[:-1] if len(w) > 4 and w.endswith("s") and not w.endswith("ss") else w)  # crude plural fold
    return out


class Index:
    def __init__(self, blocks: list[PromptBlock]):
        self.blocks = blocks
        self.docs = [Counter(tokens(b.text)) for b in blocks]
        self.lengths = [sum(d.values()) or 1 for d in self.docs]
        self.avg = (sum(self.lengths) / len(self.lengths)) if self.lengths else 1
        df: Counter = Counter()
        for d in self.docs:
            df.update(d.keys())
        n = len(blocks)
        self.idf = {t: math.log(1 + (n - c + 0.5) / (c + 0.5)) for t, c in df.items()}

    def search(self, query: str, k: int = 4) -> list[PromptBlock]:
        q = set(tokens(query))
        if not q or not self.blocks:
            return []
        scored = []
        for i, d in enumerate(self.docs):
            score, matched = 0.0, 0
            for t in q:
                f = d.get(t)
                if f:
                    matched += 1
                    score += self.idf[t] * f * (K1 + 1) / (f + K1 * (1 - B + B * self.lengths[i] / self.avg))
            if matched >= min(2, len(q)):  # one shared word is not enough to call a passage relevant
                scored.append((score, i))
        scored.sort(key=lambda s: (-s[0], s[1]))
        return [self.blocks[i] for _, i in scored[:k]]
