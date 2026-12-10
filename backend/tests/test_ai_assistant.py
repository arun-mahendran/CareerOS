from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from google.genai.errors import ServerError
from httpx import ReadTimeout as HttpxReadTimeout
from pydantic import ValidationError
from requests.exceptions import ReadTimeout

from app.routers import ai
from app.services import ai_service


def test_assistant_status_reports_missing_key_name_without_exposing_credentials(monkeypatch):
    secret = "do-not-return-this-key"
    monkeypatch.setattr(
        ai,
        "get_settings",
        lambda: SimpleNamespace(GEMINI_API_KEY=secret),
    )

    status = ai.assistant_status(object())

    assert status == {"configured": True, "missing_env": None}
    assert secret not in repr(status)


def test_assistant_endpoint_returns_the_existing_provider_helper_response(monkeypatch):
    timeout_values = []
    messages = [
        {"role": "user", "content": "I know React and TypeScript."},
        {"role": "assistant", "content": "What kind of role are you targeting?"},
        {"role": "user", "content": "How can I prepare for frontend interviews?"},
    ]
    monkeypatch.setattr(
        ai,
        "get_settings",
        lambda: SimpleNamespace(GEMINI_API_KEY="test-key", ASSISTANT_TIMEOUT_SECONDS=60),
    )

    def run_ai(fn, received_messages, timeout_seconds):
        assert fn is ai_service.career_assist
        assert received_messages == messages
        timeout_values.append(timeout_seconds)
        return "Practice explaining your React projects."

    monkeypatch.setattr(ai, "_run_ai", run_ai)
    body = ai.AssistantChatIn(messages=messages)

    result = ai.career_assistant(body, object())

    assert result == {"ok": True, "answer": "Practice explaining your React projects."}
    assert timeout_values == [60]


def test_assistant_endpoint_rejects_missing_provider_configuration(monkeypatch):
    monkeypatch.setattr(
        ai,
        "get_settings",
        lambda: SimpleNamespace(GEMINI_API_KEY=" ", ASSISTANT_TIMEOUT_SECONDS=60),
    )
    body = ai.AssistantChatIn(messages=[{"role": "user", "content": "How do I find a job?"}])

    with pytest.raises(HTTPException) as error:
        ai.career_assistant(body, object())

    assert error.value.status_code == 503
    assert "GEMINI_API_KEY" in str(error.value.detail)


def test_assistant_provider_client_uses_one_attempt_and_seconds_to_milliseconds(monkeypatch):
    from google import genai

    client_options = {}
    monkeypatch.setattr(
        ai_service,
        "get_settings",
        lambda: SimpleNamespace(GEMINI_API_KEY="test-key", AI_TIMEOUT_SECONDS=30),
    )
    monkeypatch.setattr(
        genai,
        "Client",
        lambda **kwargs: client_options.update(kwargs) or object(),
    )

    ai_service._client(timeout_seconds=60, retry_attempts=1)

    assert client_options["http_options"] == {
        "timeout": 60_000,
        "retry_options": {"attempts": 1},
    }


@pytest.mark.parametrize(
    "timeout_error",
    [ReadTimeout("provider took too long"), HttpxReadTimeout("provider took too long")],
)
def test_gemini_read_timeout_returns_a_clear_gateway_timeout_without_logging_exception(
    monkeypatch, caplog, timeout_error
):
    class Model:
        def generate_content(self, **_kwargs):
            raise timeout_error

    monkeypatch.setattr(ai_service, "_client", lambda *_args, **_kwargs: SimpleNamespace(
        models=Model(),
    ))
    monkeypatch.setattr(
        ai_service,
        "get_settings",
        lambda: SimpleNamespace(GEMINI_MODEL="gemini-test"),
    )

    with pytest.raises(HTTPException) as error:
        ai_service._json("a private prompt")

    assert error.value.status_code == 504
    assert error.value.detail == "AI service timed out; please retry."
    assert "provider took too long" not in caplog.text
    assert "a private prompt" not in caplog.text


def test_gemini_deadline_exceeded_returns_a_clear_timeout_without_logging_provider_details(
    monkeypatch, caplog
):
    class Model:
        def generate_content(self, **_kwargs):
            raise ServerError(
                504,
                {
                    "error": {
                        "code": 504,
                        "status": "DEADLINE_EXCEEDED",
                        "message": "provider deadline details",
                    }
                },
            )

    monkeypatch.setattr(
        ai_service,
        "_client",
        lambda *_args, **_kwargs: SimpleNamespace(models=Model()),
    )
    monkeypatch.setattr(
        ai_service,
        "get_settings",
        lambda: SimpleNamespace(GEMINI_MODEL="gemini-3.8-flash"),
    )

    with pytest.raises(HTTPException) as error:
        ai_service._json("a private prompt")

    assert error.value.status_code == 504
    assert error.value.detail == "AI service timed out; please retry."
    assert "DEADLINE_EXCEEDED" in caplog.text
    assert "provider deadline details" not in caplog.text
    assert "a private prompt" not in caplog.text


@pytest.mark.parametrize(
    ("code", "status", "handle_rate_limit", "expected_status", "expected_message"),
    [
        (
            429,
            "RESOURCE_EXHAUSTED",
            True,
            429,
            "AI assistant is temporarily at capacity; try again shortly.",
        ),
        (
            429,
            "RESOURCE_EXHAUSTED",
            False,
            502,
            "AI assistance is temporarily unavailable. Please try again.",
        ),
        (
            500,
            "INTERNAL",
            True,
            502,
            "AI assistance is temporarily unavailable. Please try again.",
        ),
    ],
)
def test_gemini_api_errors_are_mapped_by_provider_status_without_logging_details(
    monkeypatch, caplog, code, status, handle_rate_limit, expected_status, expected_message
):
    class Model:
        def generate_content(self, **_kwargs):
            raise ServerError(
                code,
                {
                    "error": {
                        "code": code,
                        "status": status,
                        "message": "provider details must not be logged",
                    }
                },
            )

    monkeypatch.setattr(
        ai_service,
        "_client",
        lambda *_args, **_kwargs: SimpleNamespace(models=Model()),
    )
    monkeypatch.setattr(
        ai_service,
        "get_settings",
        lambda: SimpleNamespace(GEMINI_MODEL="gemini-3.8-flash"),
    )

    with pytest.raises(HTTPException) as error:
        ai_service._json("a private prompt", handle_rate_limit=handle_rate_limit)

    assert error.value.status_code == expected_status
    assert error.value.detail == expected_message
    assert f"status={status}" in caplog.text
    assert "provider details must not be logged" not in caplog.text
    assert "a private prompt" not in caplog.text


def test_assistant_outer_timeout_uses_the_same_clear_message(monkeypatch):
    class Future:
        def result(self, timeout):
            raise ai.FutureTimeout()

    monkeypatch.setattr(
        ai,
        "_pool",
        SimpleNamespace(submit=lambda *_args, **_kwargs: Future()),
    )

    with pytest.raises(HTTPException) as error:
        ai._run_ai(lambda: None, timeout_seconds=60)

    assert error.value.status_code == 504
    assert error.value.detail == "AI service timed out; please retry."


def test_assistant_allows_consecutive_user_turns_and_rejects_invalid_history():
    with pytest.raises(ValidationError):
        ai.AssistantChatIn(messages=[
            {"role": "assistant", "content": "Hello."},
            {"role": "user", "content": "What should I do?"},
        ])
    consecutive_user_messages = ai.AssistantChatIn(messages=[
        {"role": "user", "content": "First question."},
        {"role": "assistant", "content": "A response."},
        {"role": "user", "content": "A failed follow-up."},
        {"role": "user", "content": "A new question after that failure."},
    ])
    assert len(consecutive_user_messages.messages) == 4
    with pytest.raises(ValidationError):
        ai.AssistantChatIn(messages=[
            {"role": "user", "content": "A question."},
            {"role": "assistant", "content": "This cannot be the final turn."},
        ])
    with pytest.raises(ValidationError):
        ai.AssistantChatIn(messages=[
            {"role": "user", "content": f"Message {i}"} for i in range(13)
        ])


def test_career_assist_uses_user_supplied_facts_and_returns_real_provider_answer(monkeypatch):
    captured = {}

    def generate(
        prompt,
        timeout_seconds,
        thinking_level,
        max_output_tokens,
        retry_attempts,
        handle_rate_limit,
    ):
        captured["prompt"] = prompt
        captured["timeout_seconds"] = timeout_seconds
        captured["thinking_level"] = thinking_level
        captured["max_output_tokens"] = max_output_tokens
        captured["retry_attempts"] = retry_attempts
        captured["handle_rate_limit"] = handle_rate_limit
        return {"answer": "Start with a focused portfolio project."}

    monkeypatch.setattr(ai_service, "_json", generate)

    answer = ai_service.career_assist(
        [
            {"role": "user", "content": "I have used React for one year."},
            {"role": "assistant", "content": "Have you tried Next.js?"},
            {"role": "user", "content": "What project should I build?"},
        ],
        timeout_seconds=45,
    )

    assert answer == "Start with a focused portfolio project."
    assert '"I have used React for one year."' in captured["prompt"]
    assert '"Have you tried Next.js?"' in captured["prompt"]
    assert "Never claim to have analyzed" in captured["prompt"]
    assert captured["timeout_seconds"] == 45
    assert captured["thinking_level"] == "low"
    assert captured["max_output_tokens"] == 1024
    assert captured["retry_attempts"] == 1
    assert captured["handle_rate_limit"] is True


def test_gemini_three_request_uses_low_thinking_without_legacy_temperature(monkeypatch):
    captured = {}

    class Model:
        def generate_content(self, **kwargs):
            captured.update(kwargs)
            return SimpleNamespace(text='{"answer":"A short answer."}')

    monkeypatch.setattr(
        ai_service,
        "_client",
        lambda *_args, **_kwargs: SimpleNamespace(models=Model()),
    )
    monkeypatch.setattr(
        ai_service,
        "get_settings",
        lambda: SimpleNamespace(GEMINI_MODEL="gemini-3.8-flash"),
    )

    result = ai_service._json(
        "short prompt",
        timeout_seconds=60,
        thinking_level="low",
        max_output_tokens=1024,
    )

    assert result == {"answer": "A short answer."}
    assert captured["config"]["thinking_config"] == {"thinking_level": "low"}
    assert captured["config"]["response_mime_type"] == "application/json"
    assert captured["config"]["max_output_tokens"] == 1024
    assert "temperature" not in captured["config"]


def test_gemini_two_request_keeps_temperature_without_gemini_three_thinking_config(monkeypatch):
    captured = {}

    class Model:
        def generate_content(self, **kwargs):
            captured.update(kwargs)
            return SimpleNamespace(text='{"answer":"A short answer."}')

    monkeypatch.setattr(
        ai_service,
        "_client",
        lambda *_args, **_kwargs: SimpleNamespace(models=Model()),
    )
    monkeypatch.setattr(
        ai_service,
        "get_settings",
        lambda: SimpleNamespace(GEMINI_MODEL="gemini-2.5-flash"),
    )

    ai_service._json("short prompt", timeout_seconds=60, thinking_level="low")

    assert captured["config"]["temperature"] == 0.3
    assert "thinking_config" not in captured["config"]


def test_career_assist_rejects_an_empty_provider_answer(monkeypatch):
    monkeypatch.setattr(ai_service, "_json", lambda *_args, **_kwargs: {"answer": " "})

    with pytest.raises(HTTPException) as error:
        ai_service.career_assist(
            [{"role": "user", "content": "How do I prepare?"}],
        )

    assert error.value.status_code == 502
