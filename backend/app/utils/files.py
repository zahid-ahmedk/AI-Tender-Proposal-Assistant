import re
import unicodedata
import zipfile
from pathlib import Path

ALLOWED_EXTENSIONS = {".pdf": "pdf", ".docx": "docx", ".xlsx": "xlsx"}
MIME_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}
MAX_ZIP_UNCOMPRESSED = 500 * 1024 * 1024  # zip-bomb guard for DOCX/XLSX
MAX_ZIP_ENTRIES = 10_000
_REQUIRED_PART = {"docx": "word/document.xml", "xlsx": "xl/workbook.xml"}


class FileRejected(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


def sanitize_filename(name: str | None) -> str:
    """Keep only a safe display name. The stored file never uses it as a path."""
    name = unicodedata.normalize("NFC", name or "")
    name = name.replace("\\", "/").rsplit("/", 1)[-1]
    name = re.sub(r"[\x00-\x1f\x7f]", "", name).strip(" .")
    if not name:
        return "document"
    stem, dot, ext = name.rpartition(".")
    if not dot:
        return name[:150]
    return f"{stem[:150 - len(ext) - 1]}.{ext}" if len(name) > 150 else name


def kind_for(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    kind = ALLOWED_EXTENSIONS.get(ext)
    if kind is None:
        raise FileRejected("unsupported_file_type", "Only PDF, DOCX and XLSX files are supported")
    return kind


def validate_content(kind: str, path: Path) -> None:
    """Check the bytes really are the claimed type, so a renamed .txt is not accepted as a PDF."""
    with open(path, "rb") as f:
        head = f.read(1024)
    if kind == "pdf":
        if b"%PDF-" not in head:
            raise FileRejected("unsupported_file_type", "File content is not a valid PDF")
        return
    try:
        with zipfile.ZipFile(path) as z:
            infos = z.infolist()
            if len(infos) > MAX_ZIP_ENTRIES or sum(i.file_size for i in infos) > MAX_ZIP_UNCOMPRESSED:
                raise FileRejected("unsupported_file_type", "File is too large when unpacked")
            if _REQUIRED_PART[kind] not in {i.filename for i in infos}:
                raise FileRejected("unsupported_file_type", f"File content is not a valid {kind.upper()}")
    except zipfile.BadZipFile:
        raise FileRejected("unsupported_file_type", f"File content is not a valid {kind.upper()}")
