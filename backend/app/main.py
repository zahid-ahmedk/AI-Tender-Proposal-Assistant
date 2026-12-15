import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import analysis, auth, checklist, clarifications, deadlines, documents, evidence, requirements, reviews, tenders, users
from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.middleware import BodySizeLimit

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

settings = get_settings()
@asynccontextmanager
async def lifespan(_: FastAPI):
    # Work left 'running' by a process that no longer exists would otherwise stay stuck forever.
    try:
        from app.db.session import SessionLocal
        from app.services.analysis_service import recover_interrupted_work
        recovered = recover_interrupted_work(SessionLocal)
        if recovered["jobs"] or recovered["documents"]:
            logging.getLogger("tenderiq").warning("Marked interrupted work as failed: %s", recovered)
    except Exception as exc:
        logging.getLogger("tenderiq").warning("Startup recovery skipped (database not ready?): %s", type(exc).__name__)
    yield


app = FastAPI(title="TenderIQ API", version="0.2.0", docs_url="/docs", openapi_url="/openapi.json", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(BodySizeLimit)
install_error_handlers(app)

api = APIRouter(prefix="/api")
api.include_router(auth.router)
api.include_router(users.router)
api.include_router(tenders.router)
api.include_router(documents.router)
api.include_router(evidence.router)
for _r in (analysis, requirements, checklist, clarifications, deadlines, reviews):
    api.include_router(_r.router)
app.include_router(api)


@app.get("/health", tags=["meta"])
def health() -> dict:
    return {"status": "ok"}
