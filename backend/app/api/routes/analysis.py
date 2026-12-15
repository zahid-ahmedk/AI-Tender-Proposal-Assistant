import uuid

from fastapi import APIRouter, BackgroundTasks, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Ctx, get_ctx, get_llm_client, get_session_factory, require_manager
from app.core.errors import AppError, NotFound
from app.db.session import get_db
from app.models import AnalysisJob
from app.schemas.analysis import AnalyzeAccepted, AnalyzeRequest, JobOut
from app.services import analysis_service as svc
from app.services import assessment_service
from app.services.tender_service import get_tender

router = APIRouter(tags=["analysis"])


def _job_out(j: AnalysisJob) -> JobOut:
    return JobOut(id=j.id, tender_id=j.tender_id, kind=j.kind, status=j.status, stage=j.stage, progress=j.progress,
                  error_code=(j.result or {}).get("errorCode") if j.status == "failed" else None,
                  error_message=j.error_message, provider=j.llm_provider, model=j.llm_model,
                  started_at=j.started_at, finished_at=j.finished_at)


@router.post("/tenders/{tender_id}/analyze", response_model=AnalyzeAccepted, status_code=202)
def analyze(tender_id: uuid.UUID, background: BackgroundTasks, body: AnalyzeRequest | None = None,
            ctx: Ctx = Depends(require_manager), db: Session = Depends(get_db), client=Depends(get_llm_client),
            session_factory=Depends(get_session_factory)):
    """Returns a job id immediately; the analysis runs in the background. Poll GET /analysis-jobs/{id}."""
    job = svc.start_analysis(db, ctx, get_tender(db, ctx, tender_id), client)
    background.add_task(svc.run_analysis, session_factory, client, job.id)
    return AnalyzeAccepted(job_id=job.id, status="queued", stage=job.stage, progress=job.progress)


@router.post("/tenders/{tender_id}/assess", response_model=AnalyzeAccepted, status_code=202)
def assess(tender_id: uuid.UUID, background: BackgroundTasks, ctx: Ctx = Depends(require_manager),
           db: Session = Depends(get_db), client=Depends(get_llm_client), session_factory=Depends(get_session_factory)):
    """Checks every requirement against the company evidence library, in the background. Poll /analysis-jobs/{id}."""
    job = assessment_service.start_assessment(db, ctx, get_tender(db, ctx, tender_id), client)
    background.add_task(assessment_service.run_assessment, session_factory, client, job.id)
    return AnalyzeAccepted(job_id=job.id, status="queued", stage=job.stage, progress=job.progress)


@router.get("/tenders/{tender_id}/assessment")
def get_assessment(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    """The latest completed assessment run: counts per status, warnings and when it finished."""
    tender = get_tender(db, ctx, tender_id)
    job = db.scalars(select(AnalysisJob).where(
        AnalysisJob.tender_id == tender.id, AnalysisJob.organization_id == ctx.org_id, AnalysisJob.kind == "assessment",
        AnalysisJob.status == "succeeded").order_by(AnalysisJob.finished_at.desc())).first()
    if job is None:
        raise AppError("not_found", "No completed assessment for this tender yet", 404)
    return {"jobId": str(job.id), "finishedAt": job.finished_at, **job.result}


@router.get("/analysis-jobs/{job_id}", response_model=JobOut)
def get_job(job_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    job = db.scalar(select(AnalysisJob).where(AnalysisJob.id == job_id, AnalysisJob.organization_id == ctx.org_id))
    if job is None:
        raise NotFound("Analysis job")
    return _job_out(job)


@router.get("/tenders/{tender_id}/analysis")
def get_analysis(tender_id: uuid.UUID, ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    """The latest completed analysis: metadata, scope, submission requirements, stats and warnings."""
    tender = get_tender(db, ctx, tender_id)
    job = db.scalars(select(AnalysisJob).where(
        AnalysisJob.tender_id == tender.id, AnalysisJob.organization_id == ctx.org_id,
        AnalysisJob.kind == "extraction", AnalysisJob.status == "succeeded").order_by(AnalysisJob.finished_at.desc())).first()
    if job is None:
        raise AppError("not_found", "No completed analysis for this tender yet", 404)
    return {"jobId": str(job.id), "finishedAt": job.finished_at, **job.result}
