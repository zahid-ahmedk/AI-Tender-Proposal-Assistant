"""document warnings column; duplicate detection moves from a DB constraint to the service

Revision ID: 0002
Revises: 0001
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("document_versions") as batch:
        batch.add_column(sa.Column(
            "warnings", sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"), nullable=True))
        batch.drop_constraint("uq_document_versions_tender_sha", type_="unique")
        batch.create_index("ix_document_versions_tender_sha", ["tender_id", "sha256"])


def downgrade() -> None:
    with op.batch_alter_table("document_versions") as batch:
        batch.drop_index("ix_document_versions_tender_sha")
        batch.create_unique_constraint("uq_document_versions_tender_sha", ["tender_id", "sha256"])
        batch.drop_column("warnings")
