# backend/app/services/ai_fallback.py
"""
Centralized Gemini & Groq model fallback helpers.
Automatically tries newer/higher-quota free-tier models first and falls back cleanly on
404 NOT_FOUND (deprecated model), 429 RESOURCE_EXHAUSTED (rate limit), or 5xx errors.
"""
import logging
from google import genai
from google.genai import types
from groq import AsyncGroq
from app.core.config import settings

logger = logging.getLogger("nemo.ai")

gemini_client = genai.Client(api_key=settings.GEMINI_API_KEY) if settings.GEMINI_API_KEY else None
groq_client = AsyncGroq(api_key=settings.GROQ_API_KEY)


def get_gemini_models() -> list[str]:
    raw = (settings.GEMINI_MODELS or "").split(",")
    models = [m.strip() for m in raw if m.strip()]
    return models or [
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-3-flash-preview",
        "gemini-2.5-flash-lite",
    ]


def get_groq_models(primary: str | None = None) -> list[str]:
    ordered: list[str] = []
    for m in [primary, settings.GROQ_MODEL, *(settings.GROQ_FALLBACK_MODELS or "").split(",")]:
        name = (m or "").strip()
        if name and name not in ordered:
            ordered.append(name)
    return ordered or ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"]


def _is_retryable_model_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    retry_signals = (
        "404",
        "not_found",
        "not found",
        "no longer available",
        "deprecated",
        "429",
        "rate limit",
        "rate_limit",
        "resource_exhausted",
        "quota",
        "500",
        "502",
        "503",
        "504",
        "overloaded",
        "unavailable",
        "decommissioned",
        "does not exist",
    )
    return any(sig in msg for sig in retry_signals)


def gemini_generate_with_fallback(
    contents: list,
    config: types.GenerateContentConfig | None = None,
) -> tuple[object, str]:
    """Synchronously calls Gemini across the configured free-tier fallback chain."""
    if gemini_client is None:
        raise RuntimeError("GEMINI_API_KEY is not configured in backend/.env.")

    models = get_gemini_models()
    last_exc: Exception | None = None

    for idx, model_name in enumerate(models):
        try:
            resp = gemini_client.models.generate_content(
                model=model_name,
                contents=contents,
                config=config,
            )
            if idx > 0:
                logger.info("Gemini fallback succeeded with model=%s", model_name)
            return resp, model_name
        except Exception as exc:
            last_exc = exc
            if _is_retryable_model_error(exc) and idx < len(models) - 1:
                logger.warning("Gemini model=%s failed (%s); trying next fallback.", model_name, str(exc)[:140])
                continue
            raise

    raise RuntimeError(f"All Gemini models failed. Last error: {last_exc}")


def gemini_text_fallback(
    messages: list[dict],
    temperature: float = 0.25,
    max_tokens: int = 900,
) -> tuple[str, str]:
    """Emergency text-only fallback using Gemini if every Groq model is unavailable."""
    system_parts = [m["content"] for m in messages if m.get("role") == "system" and m.get("content")]
    transcript_lines = []
    for m in messages:
        role = m.get("role")
        content = m.get("content")
        if role in ("user", "assistant") and content:
            transcript_lines.append(f"{role.upper()}: {content}")

    prompt = "\n\n".join(transcript_lines) or "Respond helpfully."
    cfg = types.GenerateContentConfig(
        system_instruction="\n\n".join(system_parts) if system_parts else None,
        temperature=temperature,
        max_output_tokens=max_tokens,
    )
    resp, model_name = gemini_generate_with_fallback(contents=[prompt], config=cfg)
    return (getattr(resp, "text", None) or "").strip(), model_name


async def groq_chat_with_fallback(
    messages: list[dict],
    primary_model: str | None = None,
    **kwargs,
):
    """Calls Groq chat completions across primary + fallback models."""
    models = get_groq_models(primary=primary_model)
    last_exc: Exception | None = None

    for idx, model_name in enumerate(models):
        try:
            call_kwargs = dict(kwargs)
            # Only pass reasoning_effort to GPT-OSS models (avoids 400 on Qwen fallback)
            if "reasoning_effort" in call_kwargs and not model_name.startswith("openai/gpt-oss"):
                call_kwargs.pop("reasoning_effort", None)
            resp = await groq_client.chat.completions.create(
                model=model_name,
                messages=messages,
                **call_kwargs,
            )
            if idx > 0:
                logger.info("Groq fallback succeeded with model=%s", model_name)
            return resp, model_name
        except Exception as exc:
            last_exc = exc
            if _is_retryable_model_error(exc) and idx < len(models) - 1:
                logger.warning("Groq model=%s failed (%s); trying next fallback.", model_name, str(exc)[:140])
                continue
            raise

    raise RuntimeError(f"All Groq models failed. Last error: {last_exc}")
