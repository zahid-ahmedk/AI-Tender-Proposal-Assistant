"""What we accept from the model for a compliance assessment. Unknown fields are ignored, and the model's own
word is only a suggestion: the service decides the final status from the evidence it could verify."""
import re
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, ValidationError

from app.schemas.llm_output import StageParseError, extract_json_object


def _enum(v):
    return re.sub(r"[\s\-]+", "_", v.strip().lower()) if isinstance(v, str) else v


def _eref(v):
    if isinstance(v, int):
        return f"E{v}"
    m = re.search(r"(\d+)", v) if isinstance(v, str) else None
    return f"E{m.group(1)}" if m else ""


def _rid(v):
    m = re.search(r"(\d+)", str(v)) if v is not None else None
    return f"R{m.group(1)}" if m else ""


class LlmEvidenceCite(BaseModel):
    model_config = ConfigDict(extra="ignore")
    ref: Annotated[str, BeforeValidator(_eref)] = ""
    quote: str = Field(default="", max_length=2000)


class LlmAssessment(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: Annotated[str, BeforeValidator(_rid)]
    status: Annotated[Literal["compliant", "partially_compliant", "non_compliant", "insufficient_evidence"],
                      BeforeValidator(_enum)] = "insufficient_evidence"
    rationale: str = Field(default="", max_length=4000)
    evidence: list[LlmEvidenceCite] = []


def parse_assessments(raw: str) -> tuple[list[LlmAssessment], int]:
    data = extract_json_object(raw)
    items = data.get("assessments")
    if not isinstance(items, list):
        raise StageParseError("expected the key 'assessments' with a list")
    out, dropped = [], 0
    for item in items:
        try:
            a = LlmAssessment.model_validate(item)
            if not a.id:
                raise ValueError
            out.append(a)
        except (ValidationError, ValueError):
            dropped += 1
    return out, dropped
