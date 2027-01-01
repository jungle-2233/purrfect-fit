import json
import re
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import delete, select

from app.consults import answers, sources
from app.consults.models import ConsultSource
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


def test_urgent_question_shows_only_the_hospital(ask, add_source):
    add_source("자료")
    consult = ask("토하고 경련을 해요").json()
    assert consult["isUrgent"] and consult["aiSources"] == []
    assert consult["aiAnswer"] == answers.URGENT_ANSWER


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
    for text in [*(item["summary"] for item in ITEMS), *answers.TOPIC_ANSWERS.values()]:
        assert not wrong.search(text), text
