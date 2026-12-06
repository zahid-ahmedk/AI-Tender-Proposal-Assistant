import re

_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def clean_text(value: str | None) -> str:
    """Make extracted text safe for PostgreSQL: it cannot store NUL (0x00) and rejects lone surrogates."""
    if not value:
        return ""
    value = value.replace("\x00", "")
    value = _CONTROL.sub(" ", value)
    value = value.encode("utf-8", "ignore").decode("utf-8")
    return value.strip()


def collapse_ws(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()
