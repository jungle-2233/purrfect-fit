import json
import re
from datetime import UTC, datetime, timedelta
from typing import get_args
from uuid import uuid4

import pytest
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import delete, select

from app.consults import answers, reading, sources
from app.consults.models import ConsultSource
from app.consults.schemas import Danger
from app.pets.models import Pet
from app.users.models import User

ITEMS = json.loads(sources.FILE.read_text(encoding="utf-8"))


@pytest.fixture
def me(client, db):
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
    pet = Pet(user_id=me.id, name="콩이")
    db.add(pet)
    db.flush()

    def ask(question="사료를 바꿨더니 토해요", topic="vomiting"):
        body = {"consultId": str(uuid4()), "petId": str(pet.id)}
        return client.post("/api/consults", json=body | {"question": question, "topic": topic})

    return ask


def test_shows_only_reviewed_sources_of_the_topic(ask, add_source):
    add_source("쓸 자료")
    add_source("검토 전", reviewed=False)
    add_source("끈 자료", is_active=False)
    add_source("다른 주제", topic="skin")
    consult = ask().json()
    assert consult["aiAnswer"] == answers.TOPIC_ANSWERS["vomiting"]
    (source,) = consult["aiSources"]
    assert source["sourceId"]
    assert source | {"sourceId": ""} == {
        "sourceId": "", "title": "쓸 자료", "publisher": "기관",
        "url": "https://example.com/쓸 자료", "summary": "쓸 자료 요약",
    }  # fmt: skip


@pytest.mark.parametrize("topic", [None, "food", "diarrhea"])
def test_says_unknown_without_official_source(ask, add_source, topic):
    add_source("구토")
    add_source("보충뿐", topic="food", kind="supplement")
    consult = ask(topic=topic).json()
    assert (consult["aiAnswer"], consult["aiSources"]) == (answers.UNKNOWN_ANSWER, [])


@pytest.mark.parametrize(
    ("question", "urgent"),
    [
        ("포도를 먹였어요", True),
        ("양파를 먹어 버렸어요", True),
        ("포도를\n먹었어요", True),
        ("포도 먹여도 돼요?", False),
    ],
)
def test_finds_eaten_poison_without_ai(ask, question, urgent):
    assert ask(question, topic=None).json()["isUrgent"] is urgent


def test_urgent_question_shows_only_the_hospital(ask, add_source):
    add_source("자료")
    consult = ask("토하고 경련을 해요").json()
    assert consult["isUrgent"] and consult["aiSources"] == []
    assert consult["aiAnswer"] == answers.urgent_answer(["seizure"])


def test_tells_every_reason_for_the_danger():
    found = answers.find_dangers(
        "포도를 먹었어요\n숨을 못 쉬어요\n눈이 튀어나왔어요\n차에 치였어요"
    )
    assert found == ["breathing", "injury", "swallowed"]
    assert set(answers.DANGER_REASONS) == set(get_args(Danger))
    *reasons, last = answers.urgent_answer(found).split("\n")
    assert reasons == [answers.DANGER_REASONS[one] for one in found]
    assert last == answers.URGENT_ANSWER


@pytest.fixture
def ai(monkeypatch):
    """LLM이 고른 것을 정한다. 부른 횟수를 calls에 남긴다."""

    def use(**picked):
        calls = []

        def reply(messages, info):
            calls.append(messages)
            args = {"signs": [], "is_urgent": False, "dangers": [], "topics": []} | picked
            return ModelResponse([ToolCallPart(info.output_tools[0].name, args)])

        model = FunctionModel(reply)
        monkeypatch.setattr(reading, "resolve_photo_model", lambda: (model, "test"))
        return calls

    return use


def test_ai_can_only_raise_the_danger(ask, add_source, ai):
    add_source("자료")
    for picked, reason in [(["collapse"], "collapse"), ([], "other")]:
        ai(is_urgent=True, dangers=picked, topics=["vomiting"])
        consult = ask("평소랑 많이 달라요").json()
        assert consult["isUrgent"] and consult["aiSources"] == []
        assert consult["aiAnswer"] == answers.urgent_answer([reason])
    ai(is_urgent=False, dangers=["collapse"])
    assert not ask("평소랑 조금 달라요").json()["isUrgent"]
    calls = ai(is_urgent=False)
    assert ask("경련을 해요").json()["isUrgent"] and calls == []


def test_ai_finds_every_topic(ask, add_source, ai):
    add_source("구토")
    add_source("설사", topic="diarrhea")
    ai(topics=["diarrhea", "vomiting", "diarrhea", "skin"])
    consult = ask("토하고 변이 물러요").json()
    assert [one["title"] for one in consult["aiSources"]] == ["구토", "설사"]
    lines = [answers.TOPIC_ANSWERS["vomiting"], answers.TOPIC_ANSWERS["diarrhea"]]
    assert (consult["topic"], consult["aiAnswer"]) == ("vomiting", "\n".join(lines))


def test_ai_reads_earlier_words_apart(ask, ai):
    calls = ai()
    ask("포도는 먹어도 돼요\n피부를 자꾸 긁어요", topic="skin")
    said = json.loads(calls[0][0].parts[-1].content)
    assert said == {"앞에 한 말": ["포도는 먹어도 돼요"], "지금 한 말": "피부를 자꾸 긁어요"}


def test_keeps_the_picked_topic(ask, ai):
    ai(topics=["food"])
    assert ask(topic="skin").json()["topic"] == "skin"


def test_ai_is_not_called_before_login(client, ai):
    calls = ai()
    del client.headers["Authorization"]
    body = {"consultId": str(uuid4()), "petId": str(uuid4()), "question": "토해요"}
    assert client.post("/api/consults", json=body).status_code == 401
    assert calls == []


def test_ai_is_called_once_and_only_for_my_pet(client, db, me, ai):
    calls = ai()
    pet = Pet(user_id=me.id, name="콩이")
    db.add(pet)
    db.flush()
    body = {"consultId": str(uuid4()), "petId": str(uuid4()), "question": "토해요"}
    assert client.post("/api/consults", json=body).status_code == 404
    assert calls == []
    body["petId"] = str(pet.id)
    replies = [client.post("/api/consults", json=body) for _ in range(2)]
    assert [reply.status_code for reply in replies] == [201, 201]
    assert len(calls) == 1


def test_daily_limit_still_finds_danger(ask, ai, monkeypatch):
    monkeypatch.setattr(reading, "QUESTIONS_PER_DAY", 2)
    calls = ai()
    assert [ask().status_code for _ in range(3)] == [201, 201, 429]
    assert len(calls) == 2
    assert ask("경련을 해요").json()["isUrgent"]  # 횟수를 다 써도 병원은 안내한다

    class Tomorrow(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.now(tz) + timedelta(days=1)

    monkeypatch.setattr(reading, "datetime", Tomorrow)
    assert ask().status_code == 201


def test_never_answers_without_reading(client, ask, monkeypatch):
    monkeypatch.setattr("app.consults.service.needs_reading", lambda *_: False)
    assert ask("경련을 해요").status_code == 409


def test_load_and_review(db, me):
    def usable():
        found = [one for topic in answers.TOPIC_ANSWERS for one in sources.find_usable(db, topic)]
        return {one.title for one in found}

    items = [item | {} for item in ITEMS[:3]]
    sources.load(db, items)
    assert usable() == set()  # 넣기만 해서는 보여 주지 않는다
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


def test_written_words_have_no_dose_or_schedule():
    assert len(ITEMS) == len({(item["topic"], item["url"]) for item in ITEMS})
    assert {item["topic"] for item in ITEMS} == set(answers.TOPIC_ANSWERS)
    wrong = re.compile(r"\d\s*(mg|ml|cc|g|알|정|방울|주|개월|일|차|회)")
    for text in [
        *(item["summary"] for item in ITEMS),
        *answers.TOPIC_ANSWERS.values(),
        *answers.DANGER_REASONS.values(),
    ]:
        assert not wrong.search(text), text
