"""Proves a quote really comes from the block the model cited.

The model only chooses a block and a quote. Page, section and clause are then taken from the stored block,
never from the model, and an item whose quote cannot be found in the text is not kept as fact.
"""
import re
from dataclasses import dataclass
from difflib import SequenceMatcher

from app.services.prompts import PromptBlock

MIN_QUOTE_CHARS = 8
FUZZY_THRESHOLD = 0.85
MAX_SOURCE_TEXT = 1000
_PUNCT = str.maketrans({"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-",
                        "\u2014": "-", "\u00a0": " "})


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.translate(_PUNCT)).strip().casefold()


@dataclass
class Located:
    block: PromptBlock
    source_text: str
    exact: bool  # False = accepted by close match; source_text is then the block's own text


def _original_span(quote: str, text: str) -> str | None:
    tokens = quote.split()
    if not tokens:
        return None
    m = re.search(r"\s+".join(re.escape(t) for t in tokens), text, re.I)
    return m.group(0) if m else None


def locate(ref: str, quote: str, scope: list[PromptBlock]) -> Located | None:
    """Find `quote` in the cited block first, then in the other blocks the model was shown."""
    nq = norm(quote)
    if len(nq) < MIN_QUOTE_CHARS or not scope:
        return None
    by_ref = {b.ref: b for b in scope}
    cited = by_ref.get(ref)
    ordered = ([cited] if cited else []) + [b for b in scope if b is not cited]

    # Models often shorten a quote with an ellipsis. Every piece must still appear verbatim in the block.
    pieces = [p.strip() for p in re.split(r"\.\.\.|\u2026", quote) if len(norm(p)) >= MIN_QUOTE_CHARS]
    for b in ordered:  # exact (ignoring case, spacing and curly quotes)
        nb = norm(b.text)
        if nq in nb:
            span = _original_span(quote, b.text) or quote.strip()
            return Located(b, span[:MAX_SOURCE_TEXT], True)
        if len(pieces) > 1 and all(norm(p) in nb for p in pieces):
            spans = [_original_span(p, b.text) or p for p in pieces]
            return Located(b, " … ".join(spans)[:MAX_SOURCE_TEXT], True)

    if cited is not None:  # close match, only against the cited block and its neighbours
        idx = scope.index(cited)
        for b in scope[max(0, idx - 2): idx + 3]:
            nb = norm(b.text)
            match = SequenceMatcher(None, nb, nq, autojunk=False).find_longest_match(0, len(nb), 0, len(nq))
            if match.size / len(nq) >= FUZZY_THRESHOLD:
                return Located(b, b.text[:MAX_SOURCE_TEXT], False)
    return None
