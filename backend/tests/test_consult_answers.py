import json
from contextlib import nullcontext
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import delete, select

from app.consults import answers, service, sources
from app.consults.models import Consult, ConsultSource
from app.core.ai import AiCallError
from app.pets.models import Pet, PetAllergy
from app.users.models import User

ITEMS = json.loads(sources.FILE.read_text(encoding="utf-8"))


@pytest.fixture
def me(client, db, monkeypatch):
    monkeypatch.setattr(service, "Session", lambda _: nullcontext(db))
    db.execute(delete(ConsultSource))
    mine = select(User).where(User.display_name == "테스트 보호자")
    return db.scalars(mine.order_by(User.created_at.desc())).first()


@pytest.fixture
def add_source(db, me):
    def add(title, topic="vomiting", reviewed=True, **values):
        row = ConsultSource(
            topic=topic, kind="official", title=title, publisher="기관",
            url=f"https://example.com/{title}", summary=f"{title} 요약",
        )  # fmt: skip
        if reviewed:
            row.reviewed_by, row.reviewed_at = me.id, datetime.now(UTC)
        for name, value in values.items():
            setattr(row, name, value)
        db.add(row)
        db.flush()

    return add


@pytest.fixture
def ask(client, db, me):
    pet = Pet(user_id=me.id, name="비밀이름", weight_kg=4.5, allergy_status="has")
    db.add(pet)
    db.flush()
    db.add(PetAllergy(pet_id=pet.id, raw_name="닭"))
    db.flush()

    def ask(question="사료를 바꿨더니 토해요", topic="vomiting"):
        body = {"consultId": str(uuid4()), "petId": str(pet.id)}
        return client.post("/api/consults", json=body | {"question": question, "topic": topic})

    return ask


@pytest.fixture
def ai(monkeypatch):
    """정해 둔 답을 차례로 주고, 받은 글을 남긴다."""

    def ai(*replies):
        prompts, left = [], list(replies)

        def reply(messages, info):
            prompts.append(str(messages[0].parts[-1].content))
            text, nos, urgent = left.pop(0)
            output = {"answer": text, "source_nos": nos, "is_urgent": urgent}
            return ModelResponse([ToolCallPart(info.output_tools[0].name, output)])

        monkeypatch.setattr(answers, "resolve_model", lambda: (FunctionModel(reply), "fake"))
        return prompts

    return ai


def test_answers_only_from_reviewed_sources(ask, add_source, ai):
    add_source("쓸 자료")
    add_source("검토 전", reviewed=False)
    add_source("끈 자료", is_active=False)
    add_source("다른 주제", topic="skin")
    prompts = ai(("기록해 두세요.", [1], False))
    consult = ask().json()
    assert consult["aiAnswer"] == "기록해 두세요."
    (source,) = consult["aiSources"]
    assert source["sourceId"]
    assert source | {"sourceId": ""} == {
        "sourceId": "", "title": "쓸 자료", "publisher": "기관",
        "url": "https://example.com/쓸 자료", "summary": "쓸 자료 요약",
    }  # fmt: skip
    prompt = json.loads(prompts[0])
    assert [one["제목"] for one in prompt["자료"]] == ["쓸 자료"]
    assert prompt["아이"] == {"몸무게 kg": 4.5, "알레르기": "닭"}
    assert "비밀이름" not in prompts[0]


def test_without_topic_reads_every_topic_that_has_official_source(ask, add_source, ai):
    add_source("구토")
    add_source("피부", topic="skin")
    add_source("보충뿐", topic="food", kind="supplement")
    prompts = ai(("", [], False))
    consult = ask(topic=None).json()
    assert {one["제목"] for one in json.loads(prompts[0])["자료"]} == {"구토", "피부"}
    assert (consult["aiAnswer"], consult["aiSources"]) == (answers.UNKNOWN_ANSWER, [])


def test_word_rule_or_ai_finds_urgent(ask, add_source, ai):
    add_source("자료")
    prompts = ai(("지켜보세요.", [1], True))
    for question in ("눈이 갑자기 안 보이는 것 같아요", "경련을 해요"):
        consult = ask(question).json()
        assert consult["isUrgent"] and consult["aiAnswer"] == answers.URGENT_ANSWER
        assert consult["aiSources"] == []
    assert len(prompts) == 1  # 낱말로 가려낸 말은 AI를 기다리지 않는다


def test_rewrites_wrong_answer_once(ask, add_source, ai):
    add_source("자료")
    ai(("5mg 먹이세요.", [1], False), ("24시간 넘으면 연락하세요. 4.5kg이에요.", [1], False))
    assert ask().json()["aiAnswer"].startswith("24시간")
    ai(("좋아요.", [2], False), ("2알 주세요.", [1], False))
    consult = ask().json()
    assert (consult["aiAnswer"], consult["aiSources"]) == (answers.FAILED_ANSWER, [])


def test_ai_failure_still_saves_the_consult(client, ask, add_source, monkeypatch):
    def fail():
        raise AiCallError("unconfigured", "없음")

    add_source("자료")
    monkeypatch.setattr(answers, "resolve_model", fail)
    consult = ask().json()
    assert consult["aiAnswer"] == answers.FAILED_ANSWER
    assert client.post(f"/api/consults/{consult['consultId']}/send").status_code == 200


def test_late_answer_does_not_erase_newer_consult(db, me, ask, monkeypatch):
    newer = uuid4()

    async def slow(*_):
        later = datetime.now(UTC) + timedelta(minutes=1)
        db.add(
            Consult(
                id=newer, user_id=me.id, pet_snapshot={}, question="새 질문",
                is_urgent=False, ai_answer="답", created_at=later,
            )
        )  # fmt: skip
        db.flush()
        return answers.Answer("늦은 답")

    monkeypatch.setattr(answers, "answer", slow)
    assert ask().status_code == 409
    assert db.scalars(select(Consult.id).where(Consult.user_id == me.id)).all() == [newer]


def test_load_and_review(db, me):
    def usable():
        return {one.title for one in sources.find_usable(db, None)}

    items = [item | {} for item in ITEMS[:3]]
    sources.load(db, items)
    assert usable() == set()  # 넣기만 해서는 AI가 쓰지 않는다
    with pytest.raises(ValueError, match="회원"):
        sources.review(db, items, "nobody@example.com", [1])
    with pytest.raises(ValueError, match="4번"):
        sources.review(db, items, me.email, [4])
    sources.review(db, items, me.email.upper(), [1, 2])
    assert usable() == {items[0]["title"], items[1]["title"]}

    sources.load(db, items)
    assert len(usable()) == 2  # 그대로면 검토 표시가 남는다
    items[0]["summary"] = "고친 요약"
    with pytest.raises(ValueError, match="load"):
        sources.review(db, items, me.email, [1])
    sources.load(db, items)
    assert usable() == {items[1]["title"]}
    sources.load(db, items[:1])
    assert usable() == set()  # 파일에서 뺀 자료는 꺼진다


def test_source_file_has_no_dose():
    assert len(ITEMS) == len({(item["topic"], item["url"]) for item in ITEMS})
    assert not [item["title"] for item in ITEMS if answers._DOSE.search(item["summary"])]


@pytest.mark.parametrize(
    ("text", "expected"),
    [("5mg", True), ("2알", True), ("1 정", True), ("4.5kg", False), ("3 정도", False)],
)
def test_finds_dose(text, expected):
    assert bool(answers._DOSE.search(text)) is expected
