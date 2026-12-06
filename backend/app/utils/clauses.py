"""Heuristic clause/section detection used by the PDF and DOCX extractors.

These are heuristics: they find numbered clauses ("4.2.1 ...") and keyword headings
("Section 4", "Appendix B"). They help source references but are never treated as certain;
the original text and page are always stored alongside.
"""
import re
from dataclasses import dataclass

_NUMBERED = re.compile(r"^\s*((?:\d{1,3}\.){0,5}\d{1,3})[.)]?\s+(\S.*)$", re.S)
_KEYWORD = re.compile(
    r"^\s*(section|article|clause|part|appendix|annex|schedule)\s+([A-Za-z0-9][A-Za-z0-9.\-]*)\b[\s:.\-–—]*(.*)$",
    re.I | re.S,
)
_MONTHS = {
    "january", "february", "march", "april", "may", "june", "july", "august",
    "september", "october", "november", "december", "jan", "feb", "mar", "apr",
    "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
}


@dataclass
class ClauseInfo:
    ref: str
    heading: bool  # looks like a heading rather than a numbered body paragraph


def _heading_like(text: str) -> bool:
    flat = text.strip()
    return len(flat) <= 100 and "\n" not in flat and not flat.endswith((".", ";", ","))


def detect_clause(text: str) -> ClauseInfo | None:
    m = _NUMBERED.match(text)
    if m:
        rest = m.group(2).strip()
        first_word = rest.split()[0].strip(".,;:").lower() if rest.split() else ""
        # Reject dates ("12 March 2026") and quantities ("10 000 units").
        if first_word in _MONTHS or rest[0].isdigit():
            return None
        return ClauseInfo(ref=m.group(1), heading=_heading_like(text))
    k = _KEYWORD.match(text)
    if k:
        return ClauseInfo(ref=f"{k.group(1).title()} {k.group(2)}".rstrip(".-"), heading=_heading_like(text))
    return None
