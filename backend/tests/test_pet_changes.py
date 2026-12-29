from datetime import datetime, timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.exc import OperationalError

from app.pet_changes import service
from app.pet_changes.models import PetChange
from app.pets.models import Pet
from app.pets.service import KST
from app.products.schemas import Ingredient
from app.snack_verdicts.service import _judge
from app.users.models import User

TODAY = datetime.now(KST).date()


@pytest.fixture
def pet(client):
    body = {"name": "콩이", "neckCm": 24, "chestCm": 40, "backCm": 30, "allergyStatus": "none"}
    return client.post("/api/pets", json=body).json()


@pytest.fixture
def talk(client, pet):
    return Talk(client, pet["petId"])


class Talk:
    """대화 하나. 같은 강아지로 새 대화를 시작할 때는 하나 더 만든다."""

    def __init__(self, client, pet_id):
        self.client, self.pet_id, self.session_id = client, pet_id, str(uuid4())
        self.url = f"/api/pets/{pet_id}/changes"

    def send(self, kind, **values):
        body = {"sessionId": self.session_id, "kind": kind, "quote": "보호자가 한 말", **values}
        return self.client.post(self.url, json=body)

    def say(self, kind, **values):
        """변화를 말하고 방금 적힌 줄을 돌려준다."""
        response = self.send(kind, **values)
        assert response.status_code == 201, response.text
        return response.json()["changes"][-1]

    def read(self):
        response = self.client.get(self.url, params={"sessionId": self.session_id})
        assert response.status_code == 200, response.text
        return response.json()

    def save(self, *changes):
        items = [{"changeId": item["changeId"], "before": item["before"]} for item in changes]
        body = {"sessionId": self.session_id, "changes": items}
        response = self.client.post(f"{self.url}/save", json=body)
        assert response.status_code == 200, response.text
        return response.json()

    def void(self, change, **values):
        body = {"sessionId": self.session_id, **values}
        return self.client.post(f"{self.url}/{change['changeId']}/void", json=body)

    def dog(self, db):
        user_id = db.get(Pet, UUID(self.pet_id)).user_id
        return service.effective_pet(db, user_id, UUID(self.pet_id), UUID(self.session_id))


def verdict(dog, code="chicken", name="닭고기"):
    return _judge(dog, [Ingredient(raw_name=name, ingredient_code=code)])[0]


def profile(client, pet):
    return client.get(f"/api/pets/{pet['petId']}").json()


def test_unsaved_values_apply_only_to_this_talk(client, db, pet, talk):
    assert verdict(talk.dog(db)) == "safe"
    talk.say("allergy", name="닭")
    chest = talk.say("chest_cm", value=38, happenedOn=str(TODAY))
    assert (chest["before"], chest["value"], chest["isSaved"]) == (40, 38, False)

    dog = talk.dog(db)
    assert (verdict(dog), dog.chest_cm, dog.neck_cm) == ("has", 38, 24)
    assert profile(client, pet) == pet

    other = Talk(client, pet["petId"])
    assert other.read() == {"changes": [], "remeasure": []}
    assert (verdict(other.dog(db)), other.dog(db).chest_cm) == ("safe", 40)


def test_saving_only_the_allergy_keeps_the_rest_for_this_talk(client, db, pet, talk):
    chicken = talk.say("allergy", name="닭")
    talk.say("weight_loss")
    assert talk.save(chicken) == [
        {"changeId": chicken["changeId"], "status": "saved", "message": None}
    ]
    assert talk.read()["remeasure"] == ["chest_cm"]
    assert verdict(talk.dog(db)) == "has"

    later = Talk(client, pet["petId"])
    assert [item["kind"] for item in later.read()["changes"]] == ["allergy"]
    assert later.read()["remeasure"] == []
    assert verdict(later.dog(db)) == "has"


def test_failed_save_keeps_the_allergy_limit(client, db, pet, talk, monkeypatch):
    chicken = talk.say("allergy", name="닭")
    chest = talk.say("chest_cm", value=38, happenedOn=str(TODAY))

    def broken(*args):
        raise OperationalError("insert", {}, Exception("연결 끊김"))

    monkeypatch.setattr(service.pets, "add_allergy", broken)
    failed, saved = talk.save(chicken, chest)
    assert (failed["status"], saved["status"]) == ("failed", "saved")
    assert "저장하지 못했어요" in failed["message"]

    assert verdict(talk.dog(db)) == "has"
    assert {item["kind"]: item["isSaved"] for item in talk.read()["changes"]} == {
        "allergy": False,
        "chest_cm": True,
    }
    assert profile(client, pet) == {**pet, "chestCm": 38}
    assert verdict(Talk(client, pet["petId"]).dog(db)) == "safe"


def test_only_a_measurement_after_the_weight_change_clears_remeasure(db, talk):
    talk.say("weight_loss", happenedOn=str(TODAY - timedelta(days=7)))
    assert talk.read()["remeasure"] == ["chest_cm"]
    assert talk.dog(db).chest_cm == 40  # 체중으로 치수를 짐작하지 않는다

    talk.say("neck_cm", value=23, happenedOn=str(TODAY))
    talk.say("chest_cm", value=39, happenedOn=str(TODAY - timedelta(days=30)))
    assert talk.read()["remeasure"] == ["chest_cm"]
    talk.say("chest_cm", value=38)  # 언제 쟀는지 모른다
    assert talk.read()["remeasure"] == ["chest_cm"]
    talk.say("chest_cm", value=38, happenedOn=str(TODAY))
    assert talk.read()["remeasure"] == []
    assert talk.dog(db).chest_cm == 38

    talk.say("weight_gain")  # 오늘 재고 나서 체중 변화를 말해도 오늘 잰 값을 쓴다
    assert talk.read()["remeasure"] == []


def test_saved_observation_is_remembered_in_the_next_talk(client, pet, talk):
    talk.save(talk.say("weight_loss"))
    later = Talk(client, pet["petId"])
    assert later.read()["remeasure"] == ["chest_cm"]
    later.save(later.say("chest_cm", value=38, happenedOn=str(TODAY)))
    assert Talk(client, pet["petId"]).read()["remeasure"] == []


def test_chest_edited_on_the_profile_screen_clears_remeasure(client, db, pet, talk):
    def edit(**values):
        return client.patch(f"/api/pets/{pet['petId']}", json=values).status_code

    talk.save(talk.say("weight_loss", happenedOn=str(TODAY)))
    assert edit(weightKg=5, chestCm=40) == 200  # 가슴둘레는 그대로다
    assert edit(chestCm=None) == 200
    assert edit(chestCm=44, breed="없는 견종") == 422
    db.rollback()  # 실제로는 요청이 끝날 때 세션이 닫히며 되돌려진다. 기록도 남지 않는다
    assert talk.read()["remeasure"] == ["chest_cm"]

    assert edit(chestCm=44) == 200
    assert talk.read()["remeasure"] == []
    assert Talk(client, pet["petId"]).read()["remeasure"] == []
    assert profile(client, pet)["chestCm"] == 44

    talk.say("weight_gain", happenedOn=str(TODAY))  # 같은 날이면 고친 값을 그대로 쓴다
    assert talk.read()["remeasure"] == []


def test_correction_voids_only_that_change(db, talk):
    talk.say("weight_loss")
    chest = talk.say("chest_cm", value=38, happenedOn=str(TODAY))
    left = talk.void(chest).json()
    assert [item["kind"] for item in left["changes"]] == ["weight_loss"]
    assert left["remeasure"] == ["chest_cm"]
    assert talk.dog(db).chest_cm == 40
    assert db.get(PetChange, UUID(chest["changeId"])).voided_at is not None  # 줄은 남는다
    assert talk.void(chest).status_code == 404
    assert talk.save(chest)[0]["status"] == "failed"


def test_saved_measurement_is_voided_only_after_the_profile_is_fixed(client, db, pet, talk):
    wrong = talk.say("chest_cm", value=38, happenedOn=str(TODAY))
    talk.save(wrong)
    assert talk.void(wrong).status_code == 409
    right = talk.say("chest_cm", value=41, happenedOn=str(TODAY))
    assert talk.void(wrong).status_code == 409  # 아직 저장하지 않았다
    talk.save(right)
    assert talk.void(wrong).status_code == 200
    assert profile(client, pet)["chestCm"] == 41
    assert [item["value"] for item in talk.read()["changes"]] == [41]


def test_allergy_limit_is_released_only_when_confirmed(db, talk):
    chicken = talk.say("allergy", name="닭")
    assert talk.void(chicken).status_code == 409
    assert verdict(talk.dog(db)) == "has"
    assert talk.void(chicken, releaseAllergy=True).status_code == 200
    assert verdict(talk.dog(db)) == "safe"

    chicken = talk.say("allergy", name="닭")
    talk.save(chicken)
    assert talk.void(chicken, releaseAllergy=True).status_code == 409


def test_editing_the_card_replaces_the_unsaved_value(client, db, pet, talk):
    talk.say("chest_cm", value=38)
    talk.say("chest_cm", value=37)
    talk.say("allergy", name="닭")
    talk.say("allergy", name="소")
    talk.say("allergy", name="닭")
    assert [(item["value"], item["name"]) for item in talk.read()["changes"]] == [
        (37, None), (None, "소"), (None, "닭"),
    ]


def test_new_allergy_is_added_to_saved_ones(client, db, pet, talk):
    client.post(f"/api/pets/{pet['petId']}/allergies", json={"name": "닭고기"})
    talk.say("allergy", name="치킨")
    talk.say("allergy", name="캥거루")
    dog = talk.dog(db)
    assert [(item.code, item.name) for item in dog.allergies] == [
        ("chicken", "닭고기"), (None, "캥거루"),
    ]
    assert dog.allergy_status == "has"


@pytest.fixture
def unsure(client, db, pet, talk):
    """알레르기를 아직 모르는 강아지와의 대화"""
    client.patch(f"/api/pets/{pet['petId']}", json={"allergyStatus": "unknown"})
    assert verdict(talk.dog(db)) == "unknown"
    return talk


def test_saying_no_allergy_makes_snacks_safe_in_this_talk(client, db, pet, unsure):
    said = unsure.say("no_allergy")
    assert (said["kind"], said["name"], said["isSaved"]) == ("no_allergy", None, False)
    assert verdict(unsure.dog(db)) == "safe"
    assert profile(client, pet)["allergyStatus"] == "unknown"
    assert verdict(Talk(client, pet["petId"]).dog(db)) == "unknown"

    unsure.say("no_allergy")  # 다시 말해도 한 줄이다
    assert len(unsure.read()["changes"]) == 1


def test_saved_no_allergy_is_kept_in_the_profile(client, db, pet, unsure):
    said = unsure.say("no_allergy")
    assert unsure.save(said)[0]["status"] == "saved"
    assert profile(client, pet)["allergyStatus"] == "none"
    assert verdict(Talk(client, pet["petId"]).dog(db)) == "safe"
    assert unsure.void(said).status_code == 409


def test_wrong_no_allergy_can_be_voided(db, unsure):
    assert unsure.void(unsure.say("no_allergy")).status_code == 200
    assert verdict(unsure.dog(db)) == "unknown"


def test_no_allergy_never_releases_a_known_allergy(client, db, pet, unsure):
    unsure.say("no_allergy")
    unsure.say("allergy", name="닭")  # 나중에 말한 알레르기가 이긴다
    assert [item["name"] for item in unsure.read()["changes"]] == ["닭"]
    unsure.send("no_allergy")
    assert [item["name"] for item in unsure.read()["changes"]] == ["닭"]
    assert verdict(unsure.dog(db)) == "has"

    client.post(f"/api/pets/{pet['petId']}/allergies", json={"name": "닭"})
    other = Talk(client, pet["petId"])
    other.send("no_allergy")
    assert other.read()["changes"] == []
    assert verdict(other.dog(db)) == "has"


def test_no_allergy_is_not_saved_over_a_newer_allergy(client, db, pet, unsure):
    said = unsure.say("no_allergy")
    client.post(f"/api/pets/{pet['petId']}/allergies", json={"name": "닭"})
    assert unsure.save(said)[0]["status"] == "failed"
    assert profile(client, pet)["allergyStatus"] == "has"
    assert verdict(unsure.dog(db)) == "has"


def test_save_does_not_overwrite_a_newer_profile(client, db, pet, talk):
    chest = talk.say("chest_cm", value=38)
    client.patch(f"/api/pets/{pet['petId']}", json={"chestCm": 41})
    result = talk.save(chest)[0]
    assert (result["status"], result["message"]) == (
        "failed", "그 사이 프로필이 바뀌었어요. 지금 값을 확인해 주세요.",
    )
    assert profile(client, pet)["chestCm"] == 41
    assert [(item["before"], item["isSaved"]) for item in talk.read()["changes"]] == [(41, False)]


def test_saving_twice_succeeds_once(client, pet, talk):
    chest = talk.say("chest_cm", value=38)
    assert talk.save(chest)[0]["status"] == "saved"
    client.patch(f"/api/pets/{pet['petId']}", json={"chestCm": 39})
    assert talk.save(chest)[0]["status"] == "saved"
    assert profile(client, pet)["chestCm"] == 39


def test_old_unsaved_values_are_deleted_except_in_this_talk(client, db, pet, talk):
    old = Talk(client, pet["petId"])
    old.say("chest_cm", value=36)
    talk.say("allergy", name="닭")
    long_ago = datetime.now(KST) - timedelta(days=2)
    for row in db.scalars(select(PetChange)):
        row.created_at = long_ago
    db.commit()
    talk.say("chest_cm", value=38)
    assert old.read()["changes"] == []
    assert verdict(talk.dog(db)) == "has"


@pytest.mark.parametrize(
    "wrong",
    [
        {"kind": "chest_cm"},
        {"kind": "chest_cm", "value": 0},
        {"kind": "chest_cm", "value": 38, "name": "닭"},
        {"kind": "allergy"},
        {"kind": "allergy", "name": " "},
        {"kind": "no_allergy", "name": "닭"},
        {"kind": "weight_loss", "value": 4},
        {"kind": "haircut"},
        {"kind": "weight_loss", "happenedOn": str(TODAY + timedelta(days=1))},
        {"kind": "weight_loss", "quote": " "},
    ],
)
def test_wrong_input_is_rejected(talk, wrong):
    assert talk.send(**wrong).status_code == 422
    assert talk.read()["changes"] == []


def test_other_owner_and_other_talk_cannot_touch_it(client, db, pet, talk):
    chest = talk.say("chest_cm", value=38)
    other = Talk(client, pet["petId"])
    assert other.void(chest).status_code == 404
    assert other.save(chest)[0]["status"] == "failed"

    stranger = User(email=f"{uuid4()}@example.com", display_name="다른 보호자")
    db.add(stranger)
    db.flush()
    db.get(Pet, UUID(pet["petId"])).user_id = stranger.id
    db.commit()
    params = {"sessionId": talk.session_id}
    assert client.get(talk.url, params=params).status_code == 404
    assert talk.send("weight_loss").status_code == 404
    assert talk.void(chest).status_code == 404
    body = {**params, "changes": [{"changeId": chest["changeId"]}]}
    assert client.post(f"{talk.url}/save", json=body).status_code == 404
    assert client.get(f"/api/pets/{pet['petId']}/follow-up").status_code == 404


def ago(days):
    return str(TODAY - timedelta(days=days))


@pytest.fixture
def follow_up(client, pet):
    def read():
        response = client.get(f"/api/pets/{pet['petId']}/follow-up")
        assert response.status_code == 200, response.text
        return response.json()

    return read


def test_weight_change_is_asked_again_from_the_14th_day(talk, follow_up):
    assert follow_up() is None
    talk.save(talk.say("weight_loss", happenedOn=ago(13)))
    assert follow_up() is None

    gain = talk.say("weight_gain", happenedOn=ago(14))
    assert follow_up() is None  # 저장하지 않았다
    talk.save(gain)
    assert follow_up() == {
        "changeId": gain["changeId"], "kind": "weight_gain", "saidOn": ago(14), "days": 14
    }
    talk.void(gain)
    assert follow_up() is None


def test_day_it_was_said_is_used_when_the_day_is_unknown(db, talk, follow_up):
    loss = talk.say("weight_loss")
    talk.save(loss)
    row = db.get(PetChange, UUID(loss["changeId"]))
    row.created_at -= timedelta(days=13)
    db.commit()
    assert follow_up() is None
    row.created_at -= timedelta(days=1)
    db.commit()
    assert (follow_up()["saidOn"], follow_up()["days"]) == (ago(14), 14)


def test_only_a_later_saved_weight_stops_the_question(talk, follow_up):
    old = talk.say("weight_loss", happenedOn=ago(30))
    recent = talk.say("weight_gain", happenedOn=ago(20))
    talk.save(old, recent, talk.say("weight_kg", value=5, happenedOn=ago(25)))
    talk.save(talk.say("chest_cm", value=38, happenedOn=ago(1)))
    assert follow_up()["changeId"] == recent["changeId"]  # 가장 최근 변화보다 먼저 쟀다

    talk.save(talk.say("weight_kg", value=4.8))
    assert follow_up()["changeId"] == recent["changeId"]  # 언제 쟀는지 모른다

    weight = talk.say("weight_kg", value=4.5, happenedOn=ago(1))
    assert follow_up()["changeId"] == recent["changeId"]  # 저장하지 않았다
    assert talk.save(weight)[0]["status"] == "saved"
    assert follow_up() is None
