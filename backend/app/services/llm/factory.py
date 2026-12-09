from app.core.config import Settings
from app.core.errors import AppError
from app.services.llm.base import LLMClient
from app.services.llm.fake import FakeLLM
from app.services.llm.openai_client import OpenAIClient


def build_llm_client(settings: Settings) -> LLMClient:
    provider = settings.llm_provider.strip().lower()
    if provider == "fake":
        return FakeLLM()
    if provider == "openai":
        key = settings.llm_api_key.get_secret_value() if settings.llm_api_key else ""
        if not key or not settings.llm_model.strip():
            raise AppError("llm_not_configured", "LLM_PROVIDER=openai needs LLM_API_KEY and LLM_MODEL in .env", 409)
        return OpenAIClient(api_key=key, model=settings.llm_model.strip(), base_url=settings.llm_base_url,
                            timeout=settings.llm_timeout_s)
    raise AppError("llm_not_configured", f"Unknown LLM_PROVIDER '{settings.llm_provider}' (use 'fake' or 'openai')", 409)
