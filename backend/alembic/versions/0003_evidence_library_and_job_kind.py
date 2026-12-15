"""company evidence library; analysis jobs get a kind (extraction | assessment)

Revision ID: 0003
Revises: 0002
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
NOW = sa.text("(CURRENT_TIMESTAMP)")


def upgrade() -> None:
    with op.batch_alter_table("analysis_jobs") as batch:
        batch.add_column(sa.Column("kind", sa.String(length=12), nullable=False, server_default="extraction"))
        batch.create_check_constraint("ck_analysis_jobs_kind", "kind IN ('extraction', 'assessment')")

    op.create_table(
        "evidence_documents",
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=300), nullable=False),
        sa.Column("evidence_type", sa.String(length=16), nullable=False),
        sa.Column("file_name", sa.String(length=300), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("storage_key", sa.String(length=300), nullable=False),
        sa.Column("mime_type", sa.String(length=120), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("page_count", sa.Integer(), nullable=True),
        sa.Column("processing_status", sa.String(length=12), nullable=False),
        sa.Column("error_code", sa.String(length=60), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("warnings", JSON, nullable=True),
        sa.Column("valid_until", sa.Date(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("uploaded_by", sa.Uuid(), nullable=True),
        sa.Column("deleted_at", sa.Date(), nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.CheckConstraint("kind IN ('pdf', 'docx', 'xlsx')", name="ck_evidence_documents_kind"),
        sa.CheckConstraint(
            "evidence_type IN ('certificate', 'policy', 'past_project', 'financial', 'insurance', 'cv', 'other')",
            name="ck_evidence_documents_type"),
        sa.CheckConstraint("processing_status IN ('uploaded', 'extracting', 'extracted', 'failed')",
                           name="ck_evidence_documents_status"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["uploaded_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("storage_key"),
    )
    op.create_index(op.f("ix_evidence_documents_organization_id"), "evidence_documents", ["organization_id"])
    op.create_index("ix_evidence_documents_org_sha", "evidence_documents", ["organization_id", "sha256"])

    op.create_table(
        "evidence_blocks",
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("evidence_document_id", sa.Uuid(), nullable=False),
        sa.Column("block_index", sa.Integer(), nullable=False),
        sa.Column("block_type", sa.String(length=12), nullable=False),
        sa.Column("page_number", sa.Integer(), nullable=True),
        sa.Column("section_ref", sa.String(length=120), nullable=True),
        sa.Column("sheet_name", sa.String(length=120), nullable=True),
        sa.Column("row_number", sa.Integer(), nullable=True),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("meta", JSON, nullable=True),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.CheckConstraint("block_type IN ('heading', 'paragraph', 'table_row', 'sheet_row')",
                           name="ck_evidence_blocks_type"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["evidence_document_id"], ["evidence_documents.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("evidence_document_id", "block_index", name="uq_evidence_blocks_order"),
    )
    op.create_index(op.f("ix_evidence_blocks_organization_id"), "evidence_blocks", ["organization_id"])
    op.create_index(op.f("ix_evidence_blocks_evidence_document_id"), "evidence_blocks", ["evidence_document_id"])


def downgrade() -> None:
    op.drop_table("evidence_blocks")
    op.drop_table("evidence_documents")
    with op.batch_alter_table("analysis_jobs") as batch:
        batch.drop_constraint("ck_analysis_jobs_kind", type_="check")
        batch.drop_column("kind")
