"""OpenAI-compatible chat completions client (plain httpx, no SDK).

Never logs prompts, responses or the API key: they contain confidential tender text.
"""
import httpx

from app.services.llm.base import LLMError


class OpenAIClient:
    name = "openai"
    external = True

    def __init__(self, *, api_key: str, model: str, base_url: str, timeout: float,
                 transport: httpx.BaseTransport | None = None):
        self._api_key, self.model = api_key, model
        self._base_url, self._timeout, self._transport = base_url.rstrip("/"), timeout, transport

    def __repr__(self) -> str:  # never expose the key
        return f"OpenAIClient(model={self.model!r})"

    def complete_json(self, *, system: str, user: str) -> str:
        payload = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "response_format": {"type": "json_object"},
        }
        try:
            with httpx.Client(timeout=self._timeout, transport=self._transport) as client:
                r = client.post(f"{self._base_url}/chat/completions", json=payload,
                                headers={"Authorization": f"Bearer {self._api_key}"})
        except httpx.TimeoutException:
            raise LLMError("llm_timeout", "The AI provider took too long to respond", retryable=True)
        except httpx.HTTPError:
            raise LLMError("llm_unreachable", "The AI provider could not be reached", retryable=True)

        if r.status_code in (401, 403):
            raise LLMError("llm_auth_failed", "The AI provider rejected the API key")
        if r.status_code == 429:
            raise LLMError("llm_rate_limited", "The AI provider rate limit was reached", retryable=True)
        if r.status_code >= 500:
            raise LLMError("llm_unavailable", f"The AI provider is unavailable (HTTP {r.status_code})", retryable=True)
        if r.status_code >= 400:
            raise LLMError("llm_request_rejected", f"The AI provider rejected the request (HTTP {r.status_code})")
        try:
            choice = r.json()["choices"][0]
            content = choice["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError):
            raise LLMError("llm_bad_response", "The AI provider returned an unexpected response", retryable=True)
        if choice.get("finish_reason") == "length":
            raise LLMError("llm_output_truncated", "The AI answer was cut off; try a smaller LLM_CHUNK_CHARS")
        if not isinstance(content, str) or not content.strip():
            raise LLMError("llm_bad_response", "The AI provider returned an empty answer", retryable=True)
        return content
