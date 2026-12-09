"""Stored values are lowercase snake_case; the API returns the display values the frontend types use."""
CATEGORY_OUT = {"technical": "Technical", "security": "Security", "legal": "Legal", "commercial": "Commercial",
                "general": "General"}
CATEGORY_IN = {v.lower(): k for k, v in CATEGORY_OUT.items()}
SEVERITY_OUT = {"low": "Low", "medium": "Medium", "high": "High"}
SEVERITY_IN = {v.lower(): k for k, v in SEVERITY_OUT.items()}
GROUP_OUT = {"forms_declarations": "Forms & Declarations", "commercial": "Commercial", "technical": "Technical",
             "company_qualification": "Company & Qualification"}


def lower_in(mapping: dict, value: str | None) -> str | None:
    """Accept 'High' or 'high' (and 'Technical'/'technical') from clients."""
    return None if value is None else mapping.get(value.strip().lower())
