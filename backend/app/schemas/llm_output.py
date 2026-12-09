"""What we accept from the model. Every item is validated on its own, so one malformed item
never throws away the rest. Unknown fields are ignored: a model cannot sneak in e.g. a compliance status."""
import json
import re
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, ValidationError


def _norm_enum(v):
    return re.sub(r"[\s\-]+", "_", v.strip().lower()) if isinstance(v, str) else v


def _norm_ref(v):
    if isinstance(v, int):
        return f"B{v}"
    if isinstance(v, str):
        m = re.search(r"(\d+)", v)
        return f"B{m.group(1)}" if m else ""
    return ""


def _opt_str(v):
    return v.strip() or None if isinstance(v, str) else None


Enum = lambda *vals: Annotated[Literal[vals], BeforeValidator(_norm_enum)]  # noqa: E731
Ref = Annotated[str, BeforeValidator(_norm_ref)]
OptStr = Annotated[str | None, BeforeValidator(_opt_str)]


class _Item(BaseModel):
    model_config = ConfigDict(extra="ignore")


class _Sourced(_Item):
    ref: Ref = ""
    quote: str = Field(default="", max_length=2000)


class SourcedValue(_Sourced):
    value: OptStr = None


class LlmContact(_Item):
    name: OptStr = None
    email: OptStr = None
    phone: OptStr = None


class LlmMetadata(_Item):
    title: SourcedValue | None = None
    ref_number: SourcedValue | None = None
    issuing_authority: SourcedValue | None = None
    submission_deadline: SourcedValue | None = None
    submission_method: SourcedValue | None = None
    contact: LlmContact | None = None


class LlmMilestone(_Item):
    label: str = Field(min_length=1, max_length=300)
    date: OptStr = None


class LlmScope(_Item):
    overview: str = ""
    scope_of_work: str = ""
    technical_scope: str = ""
    deliverables: list[str] = []
    key_obligations: list[str] = []
    milestones: list[LlmMilestone] = []


class LlmRequirement(_Sourced):
    title: str = Field(min_length=1, max_length=500)
    description: str = ""
    category: Enum("technical", "security", "legal", "commercial") = "technical"
    obligation: Enum("mandatory", "optional", "unclear") = "unclear"
    risk: Enum("low", "medium", "high") = "low"
    risk_note: str = ""


class LlmSubmissionItem(_Sourced):
    name: str = Field(min_length=1, max_length=300)
    type: Enum("form", "certification", "registration", "technical_proposal", "financial_proposal",
               "supporting_document", "instruction") = "supporting_document"
    group: Enum("forms_declarations", "commercial", "technical", "company_qualification") = "forms_declarations"
    mandatory: bool | None = None


class LlmReferencedDocument(_Sourced):
    label: str = Field(min_length=1, max_length=200)


class LlmDeadline(_Sourced):
    kind: Enum("submission", "clarification_cutoff", "site_visit", "bid_decision", "internal_review", "addendum",
               "custom") = "custom"
    label: str = Field(min_length=1, max_length=300)
    date: date


class LlmClarification(_Sourced):
    question: str = Field(min_length=1, max_length=2000)
    category: Enum("technical", "security", "legal", "commercial", "general") = "general"
    priority: Enum("low", "medium", "high") = "medium"
    kind: Enum("ambiguity", "conflict", "missing_info", "other") = "other"


STAGE_LISTS = {
    "requirements": {"requirements": LlmRequirement},
    "submission": {"submission_items": LlmSubmissionItem, "referenced_documents": LlmReferencedDocument,
                   "deadlines": LlmDeadline, "clarifications": LlmClarification},
}


class StageParseError(ValueError):
    pass


def extract_json_object(raw: str) -> dict:
    """Accept bare JSON or JSON wrapped in a markdown fence / short preamble."""
    text = raw.strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.I)
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        raise StageParseError("the answer is not a JSON object")
    try:
        data = json.loads(text[start:end + 1])
    except json.JSONDecodeError as exc:
        raise StageParseError(f"the answer is not valid JSON ({exc.msg})")
    if not isinstance(data, dict):
        raise StageParseError("the answer is not a JSON object")
    return data


def parse_stage(stage: str, raw: str) -> tuple[dict, int]:
    """Return ({field: [validated items]} or {'metadata','scope'}, number_of_invalid_items_dropped)."""
    data = extract_json_object(raw)
    dropped = 0
    if stage == "overview":
        if "metadata" not in data and "scope" not in data:
            raise StageParseError("expected the keys 'metadata' and 'scope'")
        meta_raw = data.get("metadata") if isinstance(data.get("metadata"), dict) else {}
        meta = LlmMetadata()
        for name in ("title", "ref_number", "issuing_authority", "submission_deadline", "submission_method"):
            try:
                if isinstance(meta_raw.get(name), dict):
                    setattr(meta, name, SourcedValue.model_validate(meta_raw[name]))
            except ValidationError:
                dropped += 1
        try:
            meta.contact = LlmContact.model_validate(meta_raw.get("contact") or {})
        except ValidationError:
            dropped += 1
        try:
            scope = LlmScope.model_validate(data.get("scope") or {})
        except ValidationError:
            scope, dropped = LlmScope(), dropped + 1
        return {"metadata": meta, "scope": scope}, dropped

    lists = STAGE_LISTS[stage]
    if not any(k in data for k in lists):
        raise StageParseError("expected the keys " + ", ".join(f"'{k}'" for k in lists))
    out: dict[str, list] = {}
    for key, model in lists.items():
        out[key] = []
        raw_items = data.get(key) or []
        if not isinstance(raw_items, list):
            raise StageParseError(f"'{key}' must be a list")
        for item in raw_items:
            try:
                out[key].append(model.model_validate(item))
            except ValidationError:
                dropped += 1
    return out, dropped
