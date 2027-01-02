from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

from app.auth.security import create_access_token
from app.consults.answers import find_dangers
from app.consults.models import Consult, ConsultSource, RegularVet, VetLicense
from app.core.config import settings
from app.main import app
from app.notifications.models import Notification
from app.pets.models import Pet, PetAllergy
from app.places.models import Place
from app.seller.models import SellerStore
from app.users.models import AuthSession, User

HOUR = timedelta(hours=1)


def add(db, row):
    db.add(row)
    db.flush()
    return row


def login(db, user):
    family_id = uuid4()
    expires_at = datetime.now(UTC) + timedelta(days=1)
    add(
        db,
        AuthSession(
            user_id=user.id, family_id=family_id, token_hash=uuid4().hex, expires_at=expires_at
        ),
    )
    token = create_access_token(user_id=user.id, family_id=family_id, token_version=0)
    return TestClient(app, headers={"Authorization": f"Bearer {token}"})


def new_user(db, name, account_type="buyer"):
    email = f"{uuid4()}@example.com"
    return add(db, User(email=email, display_name=name, account_type=account_type))


@pytest.fixture
def guardian(client, db):
    """client와 같은 회원"""
    db.execute(delete(ConsultSource))
    db.execute(delete(Consult))  # 내 DB에 있던 상담과 섞이지 않게 한다. 끝나면 되돌아간다
    mine = select(User).where(User.display_name == "테스트 보호자")
    return db.scalars(mine.order_by(User.created_at.desc())).first()


@pytest.fixture
def pet(db, guardian):
    pet = add(db, Pet(user_id=guardian.id, name="콩이", weight_kg=4.5, allergy_status="has"))
    add(db, PetAllergy(pet_id=pet.id, raw_name="닭"))
    return pet


class Hospital:
    def __init__(self, db, name, **place):
        self.user = new_user(db, name, "seller")
        store = add(db, SellerStore(user_id=self.user.id, store_name=name))
        values = {"is_active": True, "is_demo": True, "categories": ["hospital"]} | place
        self.place = add(db, Place(store_id=store.id, name=name, **values))
        self.license = add(
            db,
            VetLicense(
                place_id=self.place.id,
                vet_name=f"{name} 수의사",
                license_number=str(uuid4()),
                verified_at=datetime.now(UTC),
            ),
        )
        self.api = login(db, self.user)

    def list(self, view="open"):
        reply = self.api.get("/api/seller/consults", params={"view": view})
        assert reply.status_code == 200, reply.text
        return reply.json()

    def ids(self, view="open"):
        return [row["consultId"] for row in self.list(view)]

    def post(self, consult_id, action, text=None):
        body = None if text is None else {"answer": text}
        return self.api.post(f"/api/seller/consults/{consult_id}/{action}", json=body)


@pytest.fixture
def first(db):
    return Hospital(db, "첫째병원")


@pytest.fixture
def second(db):
    return Hospital(db, "둘째병원")


@pytest.fixture
def ask(client, pet):
    def ask(question="사료를 바꿨더니 토해요", **values):
        body = {"consultId": str(uuid4()), "petId": str(pet.id), "question": question} | values
        reply = client.post("/api/consults", json=body)
        assert reply.status_code == 201, reply.text
        return reply.json()

    return ask


@pytest.fixture
def send(client, ask):
    def send(regular=None):
        if regular:
            body = {"placeId": str(regular.place.id)}
            assert client.put("/api/consults/regular-vet", json=body).status_code == 204
        reply = client.post(f"/api/consults/{ask()['consultId']}/send")
        assert reply.status_code == 200, reply.text
        return reply.json()

    return send


def pass_time(db, consult_id, time):
    """time만큼 지난 것처럼 저장된 시각을 앞으로 당긴다."""
    row = db.get(Consult, UUID(consult_id), populate_existing=True)
    for name in ("sent_at", "open_at", "claimed_at", "answered_at", "follow_up_at"):
        if getattr(row, name) is not None:
            setattr(row, name, getattr(row, name) - time)
    db.commit()


def mine(client):
    return client.get("/api/consults").json()


def notices(db, user):
    return set(db.scalars(select(Notification.type).where(Notification.user_id == user.id)))


def test_asking_saves_only_the_last_unsent_consult(client, db, guardian, ask):
    ask()
    last = ask("간지러워해요", topic="skin")
    rows = db.scalars(select(Consult).where(Consult.user_id == guardian.id)).all()
    assert [str(row.id) for row in rows] == [last["consultId"]]
    assert last["status"] is None and last["aiSources"] == [] and not last["isUrgent"]
    assert last["pet"]["allergies"] == ["닭"] and last["pet"]["weightKg"] == 4.5
    assert mine(client) == []  # 보낸 상담만 보여 준다


@pytest.mark.parametrize(
    ("birth_date", "is_estimated"),
    [(date(2023, 5, 1), False), (date(2023, 5, 1), True), (None, False)],
)
def test_consult_keeps_birth_date(db, ask, pet, birth_date, is_estimated):
    pet.birth_date, pet.is_birth_date_estimated = birth_date, is_estimated
    db.flush()
    asked = ask()["pet"]
    assert asked["birthDate"] == (birth_date and str(birth_date))
    assert asked["isBirthDateEstimated"] is is_estimated


def test_asking_twice_with_same_id(client, db, ask, pet):
    body = {"consultId": ask()["consultId"], "petId": str(pet.id)}
    again = client.post("/api/consults", json=body | {"question": "사료를 바꿨더니 토해요"})
    assert (again.status_code, again.json()["consultId"]) == (201, body["consultId"])
    assert client.post("/api/consults", json=body | {"question": "다른 말"}).status_code == 409

    other = new_user(db, "다른 보호자")
    body["petId"] = str(add(db, Pet(user_id=other.id, name="보리")).id)
    reply = login(db, other).post(
        "/api/consults", json=body | {"question": "사료를 바꿨더니 토해요"}
    )
    assert reply.status_code == 409


@pytest.mark.parametrize("question", ["", " ", "가" * 1001, "a\x00b"])
def test_asking_rejects_wrong_question(client, pet, question):
    body = {"consultId": str(uuid4()), "petId": str(pet.id), "question": question}
    assert client.post("/api/consults", json=body).status_code == 422


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ("토할 때 피가 섞여요", True),
        ("귀에서 피", True),
        ("초콜릿을 조금 먹었어요", True),
        ("어제 먹은 게 포도예요", True),
        ("못 일어나요\n계속 누워 있어요", True),
        ("마카다미아를 먹었어요", True),
        ("포도를 먹였어요", True),
        ("모르고 먹인 게 초콜릿이에요", True),
        ("양파를 먹어 버렸어요", True),
        ("양파를 먹어버렸어요", True),
        ("포도를\n먹었어요", True),
        ("헛구역질을\n계속해요", True),
        ("포도 먹여도 돼요?", False),
        ("커피를 마셨어요", True),
        ("닭 뼈를 삼켰어요", True),
        ("헛구역질만 계속해요", True),
        ("배가 빵빵해요", True),
        ("몸이 축 처졌어요", True),
        ("잇몸이 하얘요", True),
        ("다리가 뻣뻣해지면서 떨어요", True),
        ("털이 뻣뻣해요", False),
        ("헛구역질을 한 번 했어요", False),
        ("초콜릿은 왜 안 되나요?", False),
        ("피부가 빨개요", False),
        ("예방접종은 언제 하나요?", False),
    ],
)
def test_is_urgent(question, expected):
    assert bool(find_dangers(question)) is expected


# 프론트 consult.test.mjs와 같은 문장이다
@pytest.mark.parametrize(
    "question",
    [
        "차에 치였어요",
        "불러도 반응이 없어요",
        "소변을 못 봐요",
        "목에 뭐가 걸렸어요",
        "뒷다리를 못 써요",
        "까만 변을 봤어요",
        "토하려는데 안 나와요",
        "침대에서 떨어졌어요",
        "다른 개한테 물렸어요",
        "벌에 쏘이고 얼굴이 부었어요",
        "몸이 차가워요",
        "감전됐어요",
        "새끼가 안 나와요",
        "항문에서 실이 나와요",
        "건전지를 삼켰어요",
        "초코 과자를 먹었어요",
        "타이레놀을 먹었어요",
        "양파 먹고 토해요",
        "피가나요",
        "숨 고르게 못 쉬어요",
        "숨 고르기 힘들어해요",
        "혀 내민 상태로 보라색이에요",
        "혀를 내밀고 있는데 보라색이에요",
        "검은 변",
    ],
)
def test_finds_danger_words(question):
    assert find_dangers(question)


@pytest.mark.parametrize(
    "question",
    [
        "초코를 안고 간식을 먹었어요",
        "개껌을 먹었어요",
        "숨바꼭질을 좋아해요",
        "커피색 푸들인데 사료를 먹었어요",
        "포도막염 약을 먹었어요",
        "포도 먹고 싶어요",
        "경기도 하남 산책길",
        "사료가 다 떨어졌어요",
        "양말 신은 사진",
        "배변패드에 오줌을 싸요",
        "산책하다 숨 고르는 사진",
        "혀 내민 사진 보라색 옷",
        "몸이 차가운 날 산책",
    ],
)
def test_ordinary_words_are_not_urgent(question):
    assert not find_dangers(question)


def test_urgent_consult_is_not_sent(client, ask):
    consult = ask("경련을 해요")
    assert consult["isUrgent"]
    assert client.post(f"/api/consults/{consult['consultId']}/send").status_code == 409


def test_whole_consult(client, db, guardian, first, send):
    consult = send()
    consult_id = consult["consultId"]
    assert (consult["status"], consult["isOpenToAll"], consult["canDelete"]) == ("sent", True, True)
    assert client.post(f"/api/consults/{consult_id}/send").json()["sentAt"] == consult["sentAt"]

    assert first.ids() == [consult_id]
    claimed = first.post(consult_id, "claim").json()
    assert (claimed["status"], claimed["isMine"]) == ("taken", True)
    assert first.ids() == [] and first.ids("mine") == [consult_id]
    [read] = mine(client)
    assert (read["status"], read["vetName"], read["canDelete"]) == (
        "taken",
        "첫째병원 수의사",
        False,
    )

    for _ in range(2):  # 같은 답변을 다시 보내도 괜찮다
        assert first.post(consult_id, "answer", "물을 조금씩 주세요").json()["status"] == "answered"
    assert first.post(consult_id, "answer", "다른 답변").status_code == 409
    assert "consult_answered" in notices(db, guardian)

    url = f"/api/consults/{consult_id}/follow-up"
    for _ in range(2):
        assert client.post(url, json={"question": "산책은요?"}).json()["status"] == "asked"
    assert client.post(url, json={"question": "하나 더요"}).status_code == 409
    assert "consult_follow_up" in notices(db, first.user)

    assert first.post(consult_id, "follow-up-answer", "쉬어 주세요").json()["status"] == "done"
    [read] = mine(client)
    assert (read["vetAnswer"], read["followUpAnswer"]) == ("물을 조금씩 주세요", "쉬어 주세요")
    assert read["vetName"] == read["followUpVetName"] == "첫째병원 수의사"
    assert "consult_follow_up_answered" in notices(db, guardian)


def test_regular_vet_goes_first_for_5_hours(client, db, first, second, send):
    consult = send(regular=first)
    consult_id = consult["consultId"]
    assert (consult["regularVetName"], consult["isOpenToAll"]) == ("첫째병원", False)
    assert notices(db, first.user) == {"consult_sent"}
    assert first.list()[0]["isFromRegular"]
    assert second.ids() == []
    assert second.post(consult_id, "claim").status_code == 404  # 있는지도 알리지 않는다

    pass_time(db, consult_id, 5 * HOUR)
    assert first.ids() == second.ids() == [consult_id]


def test_guardian_opens_to_all_early(client, second, first, send):
    consult_id = send(regular=first)["consultId"]
    opened = client.post(f"/api/consults/{consult_id}/open").json()
    assert opened["isOpenToAll"]
    assert second.ids() == [consult_id]


def test_unanswered_claim_returns_after_5_hours(client, db, first, second, send):
    consult_id = send()["consultId"]
    first.post(consult_id, "claim")
    assert second.post(consult_id, "claim").status_code == 409
    pass_time(db, consult_id, 5 * HOUR)
    [read] = mine(client)
    assert (read["status"], read["vetName"], read["canDelete"]) == ("sent", None, False)
    assert second.post(consult_id, "claim").status_code == 200
    assert first.post(consult_id, "answer", "늦은 답변").status_code == 404


def test_late_answer_is_saved_until_someone_else_claims(db, first, send):
    consult_id = send()["consultId"]
    first.post(consult_id, "claim")
    pass_time(db, consult_id, 6 * HOUR)
    assert first.post(consult_id, "answer", "답변").json()["status"] == "answered"


def test_unanswered_follow_up_goes_to_another_vet(client, db, first, second, send):
    consult_id = send()["consultId"]
    first.post(consult_id, "claim")
    first.post(consult_id, "answer", "첫 답변")
    pass_time(db, consult_id, 6 * HOUR)  # 맡은 지 오래됐어도 추가 질문부터 5시간을 기다린다
    client.post(f"/api/consults/{consult_id}/follow-up", json={"question": "산책은요?"})
    assert second.ids() == []
    assert second.post(consult_id, "claim").status_code == 409

    pass_time(db, consult_id, 5 * HOUR)
    [waiting] = second.list()
    assert (waiting["vetAnswer"], waiting["followUp"]) == ("첫 답변", "산책은요?")
    assert second.post(consult_id, "claim").status_code == 200
    assert first.post(consult_id, "follow-up-answer", "늦은 답변").status_code == 404
    second.post(consult_id, "follow-up-answer", "추가 답변")

    [read] = mine(client)
    assert (read["vetName"], read["followUpVetName"]) == ("첫째병원 수의사", "둘째병원 수의사")
    assert read["status"] == "done"
    row = db.get(Consult, UUID(consult_id), populate_existing=True)
    assert (row.answered_place_id, row.claimed_place_id) == (first.place.id, second.place.id)
    assert first.ids("mine") == [consult_id]


def test_follow_up_closes_after_7_days(client, db, first, send):
    consult_id = send()["consultId"]
    first.post(consult_id, "claim")
    first.post(consult_id, "answer", "답변")
    url = f"/api/consults/{consult_id}/follow-up"
    pass_time(db, consult_id, timedelta(days=7) + HOUR)
    assert mine(client)[0]["status"] == "done"
    assert client.post(url, json={"question": "산책은요?"}).status_code == 409


def test_delete_only_before_a_vet_claims(client, db, first, send):
    kept, removed = send()["consultId"], send()["consultId"]
    first.post(kept, "claim")
    assert client.delete(f"/api/consults/{removed}").status_code == 204
    pass_time(db, kept, 6 * HOUR)
    assert client.delete(f"/api/consults/{kept}").status_code == 409
    assert [row["consultId"] for row in mine(client)] == [kept]


def test_others_cannot_see_or_change_my_consult(db, first, send):
    consult_id = send()["consultId"]
    other = login(db, new_user(db, "다른 보호자"))
    assert other.get("/api/consults").json() == []
    for action, body in [("send", None), ("open", None), ("follow-up", {"question": "저요"})]:
        assert other.post(f"/api/consults/{consult_id}/{action}", json=body).status_code == 404
    assert other.delete(f"/api/consults/{consult_id}").status_code == 404
    assert first.post(consult_id, "answer", "맡지 않고 답변").status_code == 404
    assert other.get("/api/seller/consults", params={"view": "open"}).status_code == 403
    assert TestClient(app).get("/api/consults").status_code == 401


def test_private_values_are_not_sent(client, db, guardian, first, send):
    consult_id = send()["consultId"]
    db.get(Consult, UUID(consult_id)).answer_draft = "AI 초안"
    db.commit()
    assert first.list()[0]["answerDraft"] is None
    assert first.post(consult_id, "claim").json()["answerDraft"] == "AI 초안"
    assert guardian.email not in str(first.list("mine"))
    assert "AI 초안" not in client.get("/api/consults").text
    assert first.license.license_number not in client.get("/api/consults/vets").text


@pytest.mark.parametrize(
    "place", [{"is_active": False}, {"is_demo": False}, {"categories": ["grooming"]}, None]
)
def test_hospital_that_cannot_answer(client, db, place):
    hospital = Hospital(db, "못 하는 곳", **(place or {}))
    if place is None:  # 자격을 확인하기 전
        hospital.license.verified_at = None
        db.commit()
    assert hospital.api.get("/api/seller/consults", params={"view": "open"}).status_code == 403
    ids = [row["placeId"] for row in client.get("/api/consults/vets").json()]
    assert str(hospital.place.id) not in ids
    body = {"placeId": str(hospital.place.id)}
    assert client.put("/api/consults/regular-vet", json=body).status_code == 404


def test_regular_vet_is_changed_and_removed(client, db, guardian, first, second, send):
    def regular():
        return [row["name"] for row in client.get("/api/consults/vets").json() if row["isRegular"]]

    for hospital in (first, second):
        client.put("/api/consults/regular-vet", json={"placeId": str(hospital.place.id)})
        assert regular() == [hospital.place.name]
    # 단골이 답할 수 없게 되면 바로 모든 수의사에게 보낸다
    second.place.is_active = False
    db.commit()
    consult = send()
    assert (consult["regularVetName"], consult["isOpenToAll"]) == (None, True)
    assert client.delete("/api/consults/regular-vet").status_code == 204
    assert db.scalar(select(RegularVet).where(RegularVet.user_id == guardian.id)) is None


def test_vet_sees_when_to_answer_by(client, db, first, second, send):
    """답할 것이 있을 때만 기한을 준다. 다른 병원이 맡으면 그 병원의 기한만 남는다."""

    def claimed_at():
        return db.get(Consult, UUID(consult_id), populate_existing=True).claimed_at

    def answer_by(hospital):
        value = hospital.list("mine")[0]["answerBy"]
        return value and datetime.fromisoformat(value)

    consult_id = send()["consultId"]
    assert first.list()[0]["answerBy"] is None
    first.post(consult_id, "claim")
    assert answer_by(first) == claimed_at() + 5 * HOUR
    assert first.post(consult_id, "answer", "답변").json()["answerBy"] is None

    pass_time(db, consult_id, 6 * HOUR)
    client.post(f"/api/consults/{consult_id}/follow-up", json={"question": "산책은요?"})
    asked_at = db.get(Consult, UUID(consult_id), populate_existing=True).follow_up_at
    assert answer_by(first) == asked_at + 5 * HOUR

    pass_time(db, consult_id, 5 * HOUR)
    second.post(consult_id, "claim")
    assert answer_by(second) == claimed_at() + 5 * HOUR
    assert answer_by(first) is None


def test_consults_to_answer_come_first(db, first, send):
    waiting, answered = send()["consultId"], send()["consultId"]
    first.post(waiting, "claim")
    pass_time(db, waiting, HOUR)
    first.post(answered, "claim")
    first.post(answered, "answer", "답변")
    assert first.ids("mine") == [waiting, answered]


def test_vet_notices_open_the_consult(client, db, first, send):
    consult_id = send(regular=first)["consultId"]
    first.post(consult_id, "claim")
    first.post(consult_id, "answer", "답변")
    client.post(f"/api/consults/{consult_id}/follow-up", json={"question": "산책은요?"})
    links = db.scalars(select(Notification.link).where(Notification.user_id == first.user.id))
    assert list(links) == [f"/seller?consult={consult_id}"] * 2


def open_hospital(api, license_number):
    body = {"name": "새 병원", "vetName": "김수의", "licenseNumber": license_number}
    return api.post("/api/seller/consults/hospital", json=body)


def test_new_hospital_waits_for_license_check(client, db, send, monkeypatch):
    monkeypatch.setattr(settings, "vet_trial", False)
    send()
    vet = login(db, new_user(db, "수의사", "seller"))
    assert open_hospital(vet, uuid4().hex[:20]).status_code == 204
    assert vet.get("/api/seller/access").json()["isHospitalWaiting"] is True
    assert vet.get("/api/seller/consults?view=open").status_code == 403
    assert "새 병원" not in client.get("/api/consults/vets").text


def test_new_hospital_answers_right_away_in_trial(client, db, send, monkeypatch):
    monkeypatch.setattr(settings, "vet_trial", True)
    consult_id = send()["consultId"]
    number = uuid4().hex[:20]
    vet = login(db, new_user(db, "수의사", "seller"))
    assert vet.get("/api/seller/consults?view=open").status_code == 403
    reply = open_hospital(vet, number)
    assert reply.status_code == 204, reply.text
    access = vet.get("/api/seller/access").json()
    assert (access["storeName"], access["isHospitalWaiting"]) == ("새 병원", False)
    assert [row["consultId"] for row in vet.get("/api/seller/consults?view=open").json()] == [
        consult_id
    ]
    assert number not in client.get("/api/consults/vets").text

    # 계정 하나에 가게 하나, 면허번호 하나에 병원 하나
    assert open_hospital(vet, uuid4().hex[:20]).status_code == 409
    other = login(db, new_user(db, "다른 수의사", "seller"))
    db.commit()  # 면허번호가 겹치면 저장하지 않은 것을 모두 되돌린다
    assert open_hospital(other, number).status_code == 409
    assert other.get("/api/seller/access").status_code == 403


def test_new_shop_opens_empty_center(client, db):
    owner = login(db, new_user(db, "쇼핑몰", "seller"))
    assert owner.post("/api/seller/store", json={"name": " "}).status_code == 422
    assert owner.post("/api/seller/store", json={"name": "가" * 51}).status_code == 422
    assert owner.post("/api/seller/store", json={"name": "새 쇼핑몰"}).status_code == 204
    dashboard = owner.get("/api/seller/dashboard").json()
    assert (dashboard["store"]["storeName"], dashboard["products"]) == ("새 쇼핑몰", [])
    assert owner.post("/api/seller/store", json={"name": "또"}).status_code == 409
