"""A local, rule-based stand-in for an LLM. Nothing leaves the machine.

It reads the same prompts a real model would and answers in the same JSON shape using simple keyword rules, so the
whole pipeline (validation, source checking, storage, review) can be built and tested without an API key or sending
tender text anywhere. Its quality is far below a real model; it exists for development and tests.
"""
import json
import re
from datetime import date

_HEADER = re.compile(r"^\[(B\d+)\b[^\n]*\]\n([^\n]*)$", re.M)
_SENT_SPLIT = re.compile(r"(?<=[.;])\s+(?=[A-Z0-9])")
_MODAL = re.compile(r"\b(shall not|shall|must|is required to|are required to|required to|should)\b", re.I)
_MONTHS = {m: i for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
     "november", "december"], start=1)}
_DATE_DMY = re.compile(r"\b(\d{1,2})\s+(" + "|".join(_MONTHS) + r")\s+(\d{4})\b", re.I)
_DATE_MDY = re.compile(r"\b(" + "|".join(_MONTHS) + r")\s+(\d{1,2}),?\s+(\d{4})\b", re.I)
_DATE_ISO = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")
_REF_NO = re.compile(r"\b((?:RFP|RFQ|ITT|RFT|EOI)-?[A-Z0-9]*(?:[-/][A-Z0-9]+)+)\b")
_EMAIL = re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.-]+\b")
_APPENDIX = re.compile(r"\b(Appendix|Annex|Schedule|Addendum|Attachment)\s+([A-Z]\b|\d+\b)")
_AMBIGUOUS = re.compile(r"\b(TBD|to be confirmed|to be determined|as directed|as required by the engineer|etc\.)", re.I)


def _blocks(user: str) -> list[tuple[str, str]]:
    return [(m.group(1), m.group(2).strip()) for m in _HEADER.finditer(user)]


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in _SENT_SPLIT.split(text) if len(s.strip()) >= 12]


def _dates(text: str) -> list[str]:
    found = []
    for m in _DATE_DMY.finditer(text):
        found.append(date(int(m.group(3)), _MONTHS[m.group(2).lower()], int(m.group(1))).isoformat())
    for m in _DATE_MDY.finditer(text):
        found.append(date(int(m.group(3)), _MONTHS[m.group(1).lower()], int(m.group(2))).isoformat())
    for m in _DATE_ISO.finditer(text):
        found.append(m.group(0))
    return found


def _strip_number(s: str) -> str:
    return re.sub(r"^\s*(?:\d{1,3}(?:\.\d{1,3})*[.)]?\s+)", "", s).strip()


def _category(s: str) -> str:
    t = s.lower()
    if re.search(r"security|confidential|data protection|encrypt|access control", t):
        return "security"
    if re.search(r"\blaw\b|liabilit|indemn|penalt|liquidated|terminat|governing|dispute|insurance", t):
        return "legal"
    if re.search(r"price|payment|invoice|bond|guarantee|\bcost|\bfee|retention|warranty|currency", t):
        return "commercial"
    return "technical"


def _risk(s: str) -> tuple[str, str]:
    t = s.lower()
    if m := re.search(r"penalt\w*|liquidated damages|terminat\w*|disqualif\w*|forfeit\w*|unlimited liability", t):
        return "high", f"Contains '{m.group(0)}' wording"
    if m := re.search(r"bond|guarantee|insurance|within \d+ (?:days|hours)", t):
        return "medium", f"Contains '{m.group(0)}' wording"
    return "low", ""


class FakeLLM:
    name = "fake"
    model = "rule-based"
    external = False

    def __init__(self):
        self.calls: list[dict] = []  # recorded so tests can inspect exactly what a model would have seen

    def complete_json(self, *, system: str, user: str) -> str:
        stage = re.match(r"STAGE: (\w+)", user).group(1)
        self.calls.append({"stage": stage, "system": system, "user": user})
        if stage == "assessment":
            return json.dumps(self._assessment(user))
        blocks = _blocks(user)
        handler = {"overview": self._overview, "requirements": self._requirements, "submission": self._submission}[stage]
        return json.dumps(handler(blocks))

    # ---- stages ----

    def _overview(self, blocks):
        def sourced(value, ref, quote):
            return {"value": value, "ref": ref, "quote": quote}

        meta = {"title": sourced(None, "", ""), "ref_number": sourced(None, "", ""),
                "issuing_authority": sourced(None, "", ""), "submission_deadline": sourced(None, "", ""),
                "submission_method": sourced(None, "", ""), "contact": {"name": None, "email": None, "phone": None}}
        if blocks:
            ref, text = blocks[0]
            meta["title"] = sourced(text[:120], ref, text[:120])
        for ref, text in blocks:
            if (m := _REF_NO.search(text)) and not meta["ref_number"]["value"]:
                meta["ref_number"] = sourced(m.group(1), ref, text[max(0, m.start() - 20):m.end() + 20].strip())
            if (m := re.search(r"(?:issued by|issuing authority|client)\s*[:\-]\s*([^.|;\n]{3,80})", text, re.I)) \
                    and not meta["issuing_authority"]["value"]:
                meta["issuing_authority"] = sourced(m.group(1).strip(), ref, m.group(0).strip())
            if re.search(r"submit|submission|deadline|closing|due", text, re.I) and not meta["submission_deadline"]["value"]:
                for sentence in _sentences(text) or [text]:
                    if (d := _dates(sentence)) and re.search(r"submit|submission|deadline|closing|due", sentence, re.I):
                        meta["submission_deadline"] = sourced(d[0], ref, sentence[:300])
                        break
            if (m := re.search(r"(?:through|via)\s+(?:the\s+)?([A-Z][A-Za-z ]{2,40}? portal)", text)) \
                    and not meta["submission_method"]["value"]:
                meta["submission_method"] = sourced(m.group(1), ref, m.group(0))
            if (m := _EMAIL.search(text)) and not meta["contact"]["email"]:
                meta["contact"]["email"] = m.group(0)
        paragraphs = [t for _, t in blocks if len(t) > 40][:2]
        obligations = [s for _, t in blocks for s in _sentences(t) if re.search(r"\bshall\b", s, re.I)][:5]
        deliverables = [s for _, t in blocks for s in _sentences(t) if re.search(r"deliver|supply", s, re.I)][:5]
        return {"metadata": meta, "scope": {
            "overview": " ".join(paragraphs)[:600], "scope_of_work": "", "technical_scope": "",
            "deliverables": deliverables, "key_obligations": obligations, "milestones": []}}

    def _requirements(self, blocks):
        items = []
        for ref, text in blocks:
            for sentence in _sentences(text):
                m = _MODAL.search(sentence)
                if not m:
                    continue
                word = m.group(1).lower()
                obligation = "optional" if word == "should" else "mandatory"
                risk, note = _risk(sentence)
                items.append({"title": _strip_number(sentence)[:90], "description": sentence, "category": _category(sentence),
                              "obligation": obligation, "risk": risk, "risk_note": note, "ref": ref, "quote": sentence[:300]})
        return {"requirements": items}

    def _submission(self, blocks):
        items, refs, deadlines, clar = [], [], [], []
        patterns = [
            (r"((?:[A-Za-z0-9\-]+\s+){0,3}(?:certificate|certification))", "certification", "company_qualification"),
            (r"((?:[A-Za-z0-9\-]+\s+){0,3}registration)", "registration", "company_qualification"),
            (r"((?:[A-Za-z0-9\-]+\s+){0,2}(?:bond|guarantee))", "supporting_document", "commercial"),
            (r"((?:[A-Za-z0-9\-]+\s+){0,2}(?:declaration|form))", "form", "forms_declarations"),
            (r"(technical proposal)", "technical_proposal", "technical"),
            (r"(financial proposal|price schedule|pricing schedule)", "financial_proposal", "commercial"),
        ]
        for ref, text in blocks:
            for sentence in _sentences(text) or [text]:
                for pat, typ, group in patterns:
                    if m := re.search(pat, sentence, re.I):
                        items.append({"name": m.group(1).strip().title(), "type": typ, "group": group,
                                      "mandatory": True if _MODAL.search(sentence) or "|" in sentence and "yes" in sentence.lower() else None,
                                      "ref": ref, "quote": sentence[:300]})
                        break
                for m in _APPENDIX.finditer(sentence):
                    refs.append({"label": f"{m.group(1)} {m.group(2)}", "ref": ref, "quote": sentence[:300]})
                if d := _dates(sentence):
                    kind = ("clarification_cutoff" if re.search(r"clarification", sentence, re.I) else
                            "site_visit" if re.search(r"site visit", sentence, re.I) else
                            "addendum" if re.search(r"addend", sentence, re.I) else
                            "submission" if re.search(r"submit|submission|deadline|closing", sentence, re.I) else None)
                    if kind:
                        deadlines.append({"kind": kind, "label": _strip_number(sentence)[:120], "date": d[0],
                                          "ref": ref, "quote": sentence[:300]})
                if m := _AMBIGUOUS.search(sentence):
                    kind = "missing_info" if m.group(1).lower() in ("tbd", "to be confirmed", "to be determined") else "ambiguity"
                    clar.append({"question": f"Please clarify: {_strip_number(sentence)[:200]}", "category": _category(sentence),
                                 "priority": "medium", "kind": kind, "ref": ref, "quote": sentence[:300]})
        return {"submission_items": items, "referenced_documents": refs, "deadlines": deadlines, "clarifications": clar}

    def _assessment(self, user: str) -> dict:
        """Compare each requirement with its passages by shared words. Crude, but follows the real answer shape."""
        from app.services.retrieval import tokens

        out = []
        for m in re.finditer(r"REQUIREMENT (R\d+) [^\n]*\n(.*?)\nEVIDENCE:\n(.*?)(?=\nREQUIREMENT R\d+ |<<<END-)", user, re.S):
            label, head, rest = m.group(1), m.group(2), m.group(3)
            want = set(tokens(head))
            best, best_ratio, best_sentence = None, 0.0, ""
            for pm in re.finditer(r"^\[(E\d+)\b[^\n]*\]\n([^\n]*)$", rest, re.M):
                ref, text = pm.group(1), pm.group(2)
                for sentence in (_sentences(text) or [text]):
                    ratio = len(want & set(tokens(sentence))) / len(want) if want else 0.0
                    if ratio > best_ratio:
                        best, best_ratio, best_sentence = ref, ratio, sentence
            if best and best_ratio >= 0.6:
                status = "compliant"
            elif best and best_ratio >= 0.3:
                status = "partially_compliant"
            else:
                status = "insufficient_evidence"
            out.append({"id": label, "status": status, "rationale": f"{round(best_ratio * 100)}% of the requirement's key words appear in the evidence.",
                        "evidence": [{"ref": best, "quote": best_sentence[:300]}] if best and status != "insufficient_evidence" else []})
        return {"assessments": out}
