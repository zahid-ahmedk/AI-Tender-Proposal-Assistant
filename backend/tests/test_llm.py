import httpx
import pytest

from app.core.config import Settings
from app.core.errors import AppError
from app.schemas.llm_output import StageParseError, parse_stage
from app.services.llm.base import LLMError
from app.services.llm.factory import build_llm_client
from app.services.llm.fake import FakeLLM
from app.services.llm.openai_client import OpenAIClient
from app.services.prompts import PromptBlock, chunk_blocks
import uuid


def client_with(handler, **kw):
    return OpenAIClient(api_key="sk-test-secret", model="test-model", base_url="https://llm.example/v1", timeout=5,
                        transport=httpx.MockTransport(handler), **kw)


def ok_response(content, finish="stop"):
    return httpx.Response(200, json={"choices": [{"message": {"content": content}, "finish_reason": finish}]})


def test_openai_request_shape_and_success():
    seen = {}

    def handler(request):
        seen["url"], seen["auth"], seen["body"] = str(request.url), request.headers["authorization"], request.read()
        return ok_response('{"requirements": []}')

    out = client_with(handler).complete_json(system="SYS", user="USR")
    assert out == '{"requirements": []}'
    assert seen["url"] == "https://llm.example/v1/chat/completions" and seen["auth"] == "Bearer sk-test-secret"
    import json
    body = json.loads(seen["body"])
    assert body["model"] == "test-model" and body["response_format"] == {"type": "json_object"}
    assert [m["role"] for m in body["messages"]] == ["system", "user"]


@pytest.mark.parametrize("status,code,retryable", [
    (401, "llm_auth_failed", False), (403, "llm_auth_failed", False), (429, "llm_rate_limited", True),
    (500, "llm_unavailable", True), (503, "llm_unavailable", True), (400, "llm_request_rejected", False)])
def test_openai_error_mapping(status, code, retryable):
    with pytest.raises(LLMError) as e:
        client_with(lambda r: httpx.Response(status, json={"error": {"message": "echoed tender text"}})).complete_json(
            system="s", user="u")
    assert (e.value.code, e.value.retryable) == (code, retryable)
    assert "echoed tender text" not in e.value.message  # provider messages are never passed on


def test_openai_timeout_and_connection_errors_are_retryable():
    def boom(request):
        raise httpx.ReadTimeout("slow")

    with pytest.raises(LLMError) as e:
        client_with(boom).complete_json(system="s", user="u")
    assert e.value.code == "llm_timeout" and e.value.retryable

    def down(request):
        raise httpx.ConnectError("no route")

    with pytest.raises(LLMError) as e:
        client_with(down).complete_json(system="s", user="u")
    assert e.value.code == "llm_unreachable" and e.value.retryable


def test_openai_truncated_and_malformed_responses():
    with pytest.raises(LLMError) as e:
        client_with(lambda r: ok_response('{"a":', finish="length")).complete_json(system="s", user="u")
    assert e.value.code == "llm_output_truncated" and not e.value.retryable
    with pytest.raises(LLMError) as e:
        client_with(lambda r: httpx.Response(200, json={"unexpected": True})).complete_json(system="s", user="u")
    assert e.value.code == "llm_bad_response"
    with pytest.raises(LLMError) as e:
        client_with(lambda r: ok_response("   ")).complete_json(system="s", user="u")
    assert e.value.code == "llm_bad_response"


def test_api_key_never_appears_in_repr():
    assert "sk-test-secret" not in repr(client_with(lambda r: ok_response("{}")))


def test_factory_selects_providers_and_demands_configuration():
    assert isinstance(build_llm_client(Settings(llm_provider="fake")), FakeLLM)
    assert not FakeLLM().external
    for kwargs in ({}, {"llm_api_key": "k"}, {"llm_model": "m"}):
        with pytest.raises(AppError) as e:
            build_llm_client(Settings(llm_provider="openai", **kwargs))
        assert e.value.code == "llm_not_configured"
    c = build_llm_client(Settings(llm_provider="openai", llm_api_key="k", llm_model="m"))
    assert c.external and c.model == "m"
    with pytest.raises(AppError):
        build_llm_client(Settings(llm_provider="skynet"))


def test_production_cannot_run_with_the_dev_auth_stub():
    with pytest.raises(ValueError):
        Settings(app_env="production", dev_auth_stub=True)


def test_parse_stage_accepts_fences_and_ignores_unknown_fields():
    raw = '```json\n{"requirements": [{"title": "T", "quote": "some quote here", "ref": "b7", "status": "compliant"}]}\n```'
    parsed, dropped = parse_stage("requirements", raw)
    (item,) = parsed["requirements"]
    assert item.ref == "B7" and not hasattr(item, "status") and dropped == 0


def test_parse_stage_normalises_enum_spelling_and_rejects_unknown_values():
    parsed, dropped = parse_stage("requirements", '{"requirements": [{"title": "a", "category": "Technical", "risk": "HIGH"},'
                                                  '{"title": "b", "category": "astrology"}]}')
    assert parsed["requirements"][0].category == "technical" and parsed["requirements"][0].risk == "high" and dropped == 1


@pytest.mark.parametrize("raw", ["", "no json here", "[1, 2]", '{"unrelated": 1}', '{"requirements": "nope"}', '{"requirements": '])
def test_parse_stage_rejects_garbage(raw):
    with pytest.raises(StageParseError):
        parse_stage("requirements", raw)


def test_chunking_respects_size_and_limit():
    u = uuid.uuid4()
    blocks = [PromptBlock(f"B{i}", u, u, u, "a.pdf", "paragraph", "x" * 100, 1) for i in range(1, 21)]
    chunks, truncated = chunk_blocks(blocks, max_chars=450, max_chunks=100)
    assert not truncated and sum(len(c) for c in chunks) == 20 and all(len(c) <= 3 for c in chunks)
    limited, truncated = chunk_blocks(blocks, max_chars=450, max_chunks=2)
    assert truncated and len(limited) == 2
    huge = [PromptBlock("B1", u, u, u, "a.pdf", "paragraph", "y" * 50000, 1)]
    assert len(chunk_blocks(huge, 1000, 5)[0]) == 1  # a single oversized block still gets its own chunk
