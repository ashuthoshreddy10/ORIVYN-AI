"""Adapters for the model servers. Both speak the OpenAI wire format, so llama.cpp,
Ollama, vLLM or a hosted provider can sit behind them without code changes."""
import base64
import json
from collections.abc import AsyncIterator

import httpx

from .config import settings

# (question, passage). Each model was trained with its own; app/src/lib/device-ai.ts has the same for the model on the phone.
EMBED_PREFIX = {"embeddinggemma-2": ("task: search result | query: ", "title: none | text: "),
                "bge-small-en-v1.5": ("Represent this sentence for searching relevant passages: ", "")}


class AIUnavailable(Exception):
    pass


def _headers() -> dict:
    key = settings().llm_api_key
    return {"Authorization": f"Bearer {key.get_secret_value()}"} if key else {}


def chat_body(messages: list[dict], schema: dict | None, max_tokens: int, stream: bool) -> dict:
    body = {"model": settings().llm_model, "messages": messages, "max_tokens": max_tokens, "temperature": 0, "stream": stream}
    if schema:
        body["response_format"] = {"type": "json_schema", "json_schema": {"name": "out", "strict": True, "schema": schema}}
    if not settings().is_external(settings().llm_url):
        body["chat_template_kwargs"] = {"enable_thinking": False}
    if stream:
        body["stream_options"] = {"include_usage": True}
    return body


async def chat(messages: list[dict], schema: dict | None = None, max_tokens: int = 900, timeout: float = 300) -> tuple[str, dict]:  # noqa: ASYNC109
    s = settings()
    if not s.llm_url:
        raise AIUnavailable("no language model is configured")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(timeout, connect=5)) as http:
            r = await http.post(f"{s.llm_url}/chat/completions", json=chat_body(messages, schema, max_tokens, False), headers=_headers())
            r.raise_for_status()
            d = r.json()
            return d["choices"][0]["message"]["content"] or "", d.get("usage") or {}
    except (httpx.HTTPError, KeyError, IndexError, ValueError) as e:
        raise AIUnavailable(type(e).__name__) from e


async def chat_stream(messages: list[dict], max_tokens: int) -> AsyncIterator[dict]:
    s = settings()
    if not s.llm_url:
        raise AIUnavailable("no language model is configured")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(300, connect=5)) as http, http.stream(
                "POST", f"{s.llm_url}/chat/completions", json=chat_body(messages, None, max_tokens, True), headers=_headers()) as r:
            r.raise_for_status()
            async for line in r.aiter_lines():
                if not line.startswith("data: ") or line == "data: [DONE]":
                    continue
                d = json.loads(line[6:])
                if d.get("choices") and (t := d["choices"][0].get("delta", {}).get("content")):
                    yield {"t": t}
                if d.get("usage"):
                    yield {"usage": {k: d["usage"].get(k) for k in ("prompt_tokens", "completion_tokens")}}
    except (httpx.HTTPError, ValueError, KeyError) as e:
        raise AIUnavailable(type(e).__name__) from e


def pack(vec: list[float]) -> str:
    """Unit vector to base64 int8. Shrinks sync traffic fourfold; ranking impact is measured in docs/AI_EVALUATION.md."""
    norm = sum(x * x for x in vec) ** 0.5 or 1.0
    top = max(abs(x) for x in vec) / norm or 1.0
    return base64.b64encode(bytes(int(round(x / norm / top * 127)) & 0xFF for x in vec)).decode()


async def _vectors(http: httpx.AsyncClient, texts: list[str]) -> list[str]:
    s = settings()
    r = await http.post(f"{s.embed_url}/embeddings", json={"model": s.embed_model, "input": texts}, headers=_headers() if s.is_external(s.embed_url) else {})
    if r.status_code == 400 and len(texts) > 1:  # one of them is too long for the model: the others must not wait for it
        return [v for t in texts for v in await _vectors(http, [t])]
    if r.status_code == 400 and len(texts[0]) > 100:  # numbers and emoji take a token each; its beginning is enough to find it
        return await _vectors(http, [texts[0][:len(texts[0]) // 2]])
    r.raise_for_status()
    return [pack(d["embedding"]) for d in sorted(r.json()["data"], key=lambda d: d["index"])]


async def embed(texts: list[str], query: bool = False) -> list[str]:
    s = settings()
    if not s.embed_url:
        raise AIUnavailable("no embedding model is configured")
    out: list[str] = []
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(120, connect=5)) as http:
            for i in range(0, len(texts), 16):
                batch = [EMBED_PREFIX.get(s.embed_model, ("", ""))[0 if query else 1] + t[:1500] for t in texts[i:i + 16]]
                out += await _vectors(http, batch)
    except (httpx.HTTPError, KeyError, ValueError) as e:
        raise AIUnavailable(type(e).__name__) from e
    return out


async def reachable(url: str | None) -> bool:
    if not url:
        return False
    try:
        async with httpx.AsyncClient(timeout=3) as http:
            return (await http.get(f"{url}/models", headers=_headers())).status_code < 500
    except httpx.HTTPError:
        return False
