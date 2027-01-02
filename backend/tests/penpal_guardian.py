"""개개팅 테스트에서 함께 쓰는 보호자 한 명. 자기 로그인으로 API를 부른다."""

from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient

from app.auth.security import create_access_token
from app.main import app
from app.penpals.models import PenpalMember
from app.pets.models import Pet, PetImage
from app.users.models import AuthSession, User

URL = "/api/penpals"


class Guardian:
    def __init__(self, db, name="콩이", *, breed=None, weight=None, photo=True, is_on=True):
        self.db = db
        user = User(email=f"{uuid4()}@secret.example", display_name="비밀 이름")
        db.add(user)
        db.flush()
        self.user_id = user.id
        pet = Pet(
            user_id=user.id, name=name, breed=breed, weight_kg=weight,
            birth_date=date(2023, 4, 5), chest_cm=43.21,
        )
        db.add(pet)
        db.flush()
        self.pet_id = pet.id
        if photo:
            db.add(PetImage(pet_id=pet.id, s3_key=f"{name}/front.jpg", angle="front"))
        if is_on is not None:
            db.add(
                PenpalMember(user_id=user.id, is_on=is_on, adult_confirmed_at=datetime.now(UTC))
            )
        db.commit()
        token = create_access_token(user_id=user.id, family_id=uuid4(), token_version=0)
        self.http = TestClient(app, headers={"Authorization": f"Bearer {token}"})

    def state(self):
        response = self.http.get(URL)
        assert response.status_code == 200, response.text
        return response.json()

    def post(self, path="", **body):
        return self.http.post(f"{URL}{path}", json=body)

    def show(self, other):
        """뽑기 결과와 상관없이 other가 지금 보이는 상대가 되게 한다."""
        member = self.db.query(PenpalMember).filter_by(user_id=self.user_id).one()
        member.drawn_pet_ids = [str(other.pet_id)]
        member.draw_started_at = datetime.now(UTC)
        self.db.commit()

    def write_first(self, other, body="안녕하세요", letter_id=None, show=True):
        if show:
            self.show(other)
        return self.post(petId=str(other.pet_id), letterId=str(letter_id or uuid4()), body=body)

    def reply(self, penpal_id, body="반가워요", letter_id=None):
        return self.post(f"/{penpal_id}/letters", letterId=str(letter_id or uuid4()), body=body)

    def threads(self):
        return {thread["penpalId"]: thread for thread in self.state()["threads"]}

    def notices(self):
        return self.http.get("/api/notifications").json()["items"]


def send(sender, receiver):
    """첫 편지를 보내고 펜팔 번호를 돌려준다."""
    response = sender.write_first(receiver)
    assert response.status_code == 200, response.text
    return response.json()["threads"][0]["penpalId"]


def befriend(sender, receiver):
    """첫 편지와 답장을 주고받아 펜팔이 된다."""
    penpal_id = send(sender, receiver)
    assert receiver.reply(penpal_id).status_code == 200
    return penpal_id


def strict_client(db, user_id):
    """관리자 API는 로그인 기록까지 확인하므로 기록이 있는 로그인을 만든다."""
    family_id = uuid4()
    expires_at = datetime.now(UTC) + timedelta(hours=1)
    db.add(
        AuthSession(
            user_id=user_id, family_id=family_id, token_hash=uuid4().hex, expires_at=expires_at
        )
    )
    db.commit()
    token = create_access_token(user_id=user_id, family_id=family_id, token_version=0)
    return TestClient(app, headers={"Authorization": f"Bearer {token}"})
