from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.schemas import ApiModel
from app.main import app

client = TestClient(app)


def test_ready():
    response = client.get("/ready")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_ready_returns_503_when_db_is_down():
    dead = create_engine("postgresql+psycopg://x:x@127.0.0.1:1/x")
    app.dependency_overrides[get_db] = lambda: Session(dead)
    try:
        response = client.get("/ready")
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 503


def test_cors_allows_only_frontend():
    def allowed(origin: str) -> str | None:
        response = client.get("/ready", headers={"Origin": origin})
        return response.headers.get("access-control-allow-origin")

    assert allowed("http://localhost:3000") == "http://localhost:3000"
    assert allowed("http://evil.example") is None


def test_api_model_uses_camel_case_json():
    class Pet(ApiModel):
        weight_kg: float

    assert Pet.model_validate({"weightKg": 3.2}).model_dump(by_alias=True) == {"weightKg": 3.2}
    assert Pet(weight_kg=3.2).weight_kg == 3.2
