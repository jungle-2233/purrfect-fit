from uuid import uuid4

import pytest
from psycopg import OperationalError as PostgresError
from sqlalchemy.exc import OperationalError, SQLAlchemyError

from app.core.ai import AiCallError
from app.recommendations import router


@pytest.mark.parametrize(
    ("error", "code", "reason"),
    [
        (AiCallError("rate_limited", "HTTP 429"), "rate_limited", "HTTP 429"),
        (AiCallError("unconfigured", "키 없음"), "unconfigured", "키 없음"),
        (AiCallError("timeout", "30s"), "timeout", "30s"),
        (AiCallError("provider_error", "공급자 오류"), "provider_error", "공급자 오류"),
        (AiCallError("validation_error", "검증 오류"), "validation_error", "검증 오류"),
        (SQLAlchemyError("내부 DB 정보"), "database_error", "내부 DB 정보"),
        (OperationalError("SELECT 비밀", {}, Exception("끊김")), "database_error", "끊김"),
        (PostgresError("연결 실패"), "database_error", "연결 실패"),
    ],
)
def test_failed_turn_separates_the_message_from_the_cause(
    client, monkeypatch, caplog, error, code, reason
):
    async def fail(*args):
        raise error

    monkeypatch.setattr(router, "run_shopping_turn", fail)
    body = {"petId": str(uuid4()), "message": "옷 찾아줘"}
    response = client.post("/api/pet-agent/turns", json=body)
    assert response.status_code == 503
    assert response.json() == {
        "detail": "지금은 추천을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
        "code": code,
    }
    assert f"code={code}" in caplog.text and reason in caplog.text
    assert "비밀" not in caplog.text
