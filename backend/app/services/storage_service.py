"""Original files live on disk (swap for S3 later behind the same methods). Never in the database."""
import os
import uuid
from pathlib import Path


class LocalStorage:
    def __init__(self, root: str | Path):
        self.root = Path(root).resolve()
        (self.root / ".tmp").mkdir(parents=True, exist_ok=True)

    def new_key(self, org_id: uuid.UUID, tender_id: uuid.UUID, ext: str) -> str:
        return f"{org_id}/{tender_id}/{uuid.uuid4().hex}{ext}"  # random: the user's filename never reaches disk

    def tmp_path(self) -> Path:
        return self.root / ".tmp" / uuid.uuid4().hex

    def path(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if not p.is_relative_to(self.root):
            raise ValueError("Invalid storage key")
        return p

    def commit(self, tmp: Path, key: str) -> None:
        dest = self.path(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        os.replace(tmp, dest)

    def delete(self, key: str) -> None:
        try:
            self.path(key).unlink()
        except FileNotFoundError:
            pass
