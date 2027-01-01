"""산책 모임 들판의 실시간 연결. 확정된 참가자끼리 강아지의 자리와 채팅을 주고받는다.

아무것도 저장하지 않고 이 서버의 메모리에만 둔다. 서버를 여러 대로 늘리면
다른 서버에 붙은 참가자끼리는 서로 보이지 않으므로, 그때는 서버끼리 소식을 나누게 고쳐야 한다.
약속은 docs/data-format/walk.md에 있다.
"""

import asyncio
from collections.abc import Collection
from contextlib import suppress
from dataclasses import dataclass, field
from time import monotonic
from typing import Any
from uuid import UUID

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import TypeAdapter, ValidationError
from sqlalchemy.orm import Session

from app.auth.dependencies import (
    ensure_allowed_origin,
    get_current_claims,
    get_current_user_strict,
)
from app.auth.security import AccessTokenClaims
from app.core.db import engine
from app.walks.play import Director, Play
from app.walks.schemas import LiveInput, Say, Step, Throw, Tug, Wear
from app.walks.service import Seat, find_seat

# 화면이 다시 연결할지 정할 때 보는 닫는 번호
LOGIN_NEEDED = 4401
NOT_MEMBER = 4404  # 모임이 끝났거나, 취소됐거나, 참가자가 아니다
OPENED_ELSEWHERE = 4409  # 같은 사람이 다른 창에서 열었다
TOO_SLOW = 1013

CHECK_EVERY = 60  # 로그인과 참가가 그대로인지 다시 확인하는 간격(초). 채팅은 보낼 때마다 확인한다
MAX_WAITING = 200  # 못 보내고 쌓인 말이 이보다 많으면 끊는다. 5마리가 다 뛰어도 5초치다
MAX_CHARS = 1000
PLAY_EVERY = 0.5  # 강아지끼리 놀게 할지 살피는 간격(초)

router = APIRouter(prefix="/walks", tags=["walks"])
_incoming: TypeAdapter[Step | Say | Wear | Throw | Tug] = TypeAdapter(LiveInput)


@dataclass
class Allowance:
    """짧은 시간에 너무 많이 보내는 것을 막는다.

    burst번까지 몰아 보낼 수 있고, 1초에 per_second번씩 다시 찬다.
    """

    per_second: float
    burst: float
    left: float = field(init=False)
    at: float = field(default_factory=monotonic)

    def __post_init__(self) -> None:
        self.left = self.burst

    def take(self) -> bool:
        now = monotonic()
        self.left = min(self.burst, self.left + (now - self.at) * self.per_second)
        self.at = now
        if self.left < 1:
            return False
        self.left -= 1
        return True


@dataclass(eq=False)
class Visitor:
    """들판에 들어와 있는 참가자의 연결 하나."""

    seat: Seat
    step: dict[str, Any] | None = None  # 마지막으로 알려 준 자리
    outfit: dict[str, Any] | None = None  # 입고 있는 옷. 저장하지 않는다
    # 보낼 말. 숫자는 그 번호로 연결을 닫으라는 뜻이다
    outbox: asyncio.Queue[dict[str, Any] | int] = field(default_factory=asyncio.Queue)
    moves: Allowance = field(default_factory=lambda: Allowance(per_second=15, burst=30))
    words: Allowance = field(default_factory=lambda: Allowance(per_second=0.7, burst=5))
    changes: Allowance = field(default_factory=lambda: Allowance(per_second=0.5, burst=10))
    toys: Allowance = field(default_factory=lambda: Allowance(per_second=0.5, burst=3))

    def tell(self, message: dict[str, Any] | int) -> None:
        if self.outbox.qsize() < MAX_WAITING:
            self.outbox.put_nowait(message)
        elif self.outbox.qsize() == MAX_WAITING:
            self.outbox.put_nowait(TOO_SLOW)


class Room:
    """모임 하나의 들판. 참가자마다 연결은 하나다."""

    def __init__(self) -> None:
        self.visitors: dict[UUID, Visitor] = {}
        self.director = Director()
        self.directing: asyncio.Task[None] | None = None
        self.members: frozenset[UUID] = frozenset()  # 마지막으로 확인한 확정된 참가자

    def enter(self, visitor: Visitor) -> None:
        me = visitor.seat.member_id
        old = self.visitors.pop(me, None)
        self.members = visitor.seat.members
        visitor.tell(
            {
                "type": "here",
                "me": str(me),
                "members": [
                    {"memberId": str(member_id), "step": other.step, "outfit": other.outfit}
                    for member_id, other in self.visitors.items()
                ],
                "plays": self.director.running(monotonic()),
                "strolls": [stroll.message() for stroll in self.director.strolls()],
            }
        )
        self.visitors[me] = visitor
        if old:
            visitor.step = old.step  # 새 창이 자리를 알릴 때까지 강아지는 있던 자리에 있다
            old.tell(OPENED_ELSEWHERE)
        else:
            self.tell_others(me, {"type": "came", "memberId": str(me)})

    def leave(self, visitor: Visitor) -> None:
        me = visitor.seat.member_id
        if self.visitors.get(me) is visitor:  # 다른 창으로 바뀌었으면 그대로 있는 것이다
            del self.visitors[me]
            self.director.go(me)
            self.tell_others(me, {"type": "left", "memberId": str(me)})

    def tell_others(
        self, me: UUID, message: dict[str, Any], *, only: Collection[UUID] | None = None
    ) -> None:
        for member_id, visitor in self.visitors.items():
            if member_id != me and (only is None or member_id in only):
                visitor.tell(message)

    def start(self, play: Play, now: float) -> None:
        for visitor in self.visitors.values():
            visitor.tell({"type": "play", **play.message(now)})

    async def direct(self) -> None:
        """강아지끼리 알아서 놀게 한다. 방에 누가 있는 동안 돈다."""
        while True:
            await asyncio.sleep(PLAY_EVERY)
            now = monotonic()
            for play in self.director.tick(now, self.members):
                self.start(play, now)
            for stroll in self.director.stroll(now, self.members):
                for visitor in self.visitors.values():
                    visitor.tell({"type": "stroll", **stroll.message()})


rooms: dict[UUID, Room] = {}


@router.websocket("/{walk_id}/live")
async def live(socket: WebSocket, walk_id: UUID) -> None:
    try:
        ensure_allowed_origin(socket)  # 헤더만 읽으므로 WebSocket에도 쓸 수 있다
    except HTTPException:
        await socket.close(1008)
        return
    await socket.accept()  # 받은 뒤에 닫아야 화면이 닫은 번호를 읽는다
    try:
        claims = get_current_claims(socket)
    except HTTPException:
        await socket.close(LOGIN_NEEDED)
        return
    seat = await asyncio.to_thread(_load_seat, claims, walk_id)
    if isinstance(seat, int):
        await socket.close(seat)
        return

    visitor = Visitor(seat)
    room = rooms.setdefault(walk_id, Room())
    room.enter(visitor)
    if room.directing is None:
        room.directing = asyncio.create_task(room.direct())
    sending = asyncio.create_task(_send(socket, visitor))
    try:
        await _listen(socket, visitor, room, claims, walk_id)
    finally:
        room.leave(visitor)
        if not room.visitors and rooms.get(walk_id) is room:
            del rooms[walk_id]
            room.directing.cancel()
        sending.cancel()
        with suppress(asyncio.CancelledError):
            await sending


def _load_seat(claims: AccessTokenClaims, walk_id: UUID) -> Seat | int:
    """들판에 있어도 되면 자리를, 안 되면 닫을 번호를 준다."""
    with Session(engine) as db:
        try:
            get_current_user_strict(db, claims)  # 로그아웃했으면 토큰이 남아 있어도 안 된다
        except HTTPException:
            return LOGIN_NEEDED
        return find_seat(db, claims.user_id, walk_id) or NOT_MEMBER


async def _send(socket: WebSocket, visitor: Visitor) -> None:
    # 상대가 먼저 끊으면 보내다가 오류가 난다. 나가는 처리는 듣는 쪽(_listen)이 한다
    with suppress(WebSocketDisconnect, RuntimeError):
        while True:
            message = await visitor.outbox.get()
            if isinstance(message, int):
                await socket.close(message)
                return
            await socket.send_json(message)


async def _listen(
    socket: WebSocket, visitor: Visitor, room: Room, claims: AccessTokenClaims, walk_id: UUID
) -> None:
    now = asyncio.get_running_loop().time
    check_at = now() + CHECK_EVERY
    with suppress(WebSocketDisconnect):
        while True:
            said = None
            with suppress(TimeoutError):
                async with asyncio.timeout_at(check_at):  # 아무것도 안 보내는 사람도 확인한다
                    said = await _hear(socket, visitor)
            if said is None or isinstance(said, Say):
                seat = await asyncio.to_thread(_load_seat, claims, walk_id)
                if isinstance(seat, Seat) and seat.member_id != visitor.seat.member_id:
                    seat = NOT_MEMBER  # 취소하고 다시 신청했다
                if isinstance(seat, int):
                    visitor.tell(seat)
                    return await _wait_close(socket)
                visitor.seat, check_at = seat, now() + CHECK_EVERY
                room.members = seat.members
            if said:
                _pass_on(room, visitor, said)


async def _hear(socket: WebSocket, visitor: Visitor) -> Step | Say | Wear | Throw | Tug:
    """전해도 되는 말이 올 때까지 기다린다."""
    while True:
        text = await socket.receive_text()
        if len(text) > MAX_CHARS:
            continue
        try:
            said = _incoming.validate_json(text)
        except ValidationError:
            continue  # 화면이 새 버전일 수 있으므로 모르는 말은 넘긴다
        if isinstance(said, Step):
            if visitor.moves.take():
                return said
        elif isinstance(said, Wear):
            if visitor.changes.take():
                return said
        elif isinstance(said, Throw | Tug):
            if visitor.toys.take():
                return said
        elif visitor.words.take():
            return said
        else:
            visitor.tell({"type": "refused", "reason": "too_fast"})


def _pass_on(room: Room, visitor: Visitor, said: Step | Say | Wear | Throw | Tug) -> None:
    me = visitor.seat.member_id
    if isinstance(said, Wear):
        visitor.outfit = said.outfit and said.outfit.model_dump(mode="json", by_alias=True)
        room.tell_others(me, {"type": "wore", "memberId": str(me), "outfit": visitor.outfit})
        return
    if isinstance(said, Step):
        # 처음 알린 자리면 화면들도 그 강아지가 하던 놀이를 멈춘다
        said.auto = said.auto and me in room.director.online
        visitor.step = said.model_dump(exclude={"type"})
        room.director.move(me, (said.x, said.z), monotonic(), is_auto=said.auto)
        room.tell_others(me, {"type": "move", "memberId": str(me), **visitor.step})
        return
    if isinstance(said, Throw | Tug):
        if me not in room.director.online:  # 막 들어와서 강아지가 어디 있는지 아직 모른다
            visitor.tell({"type": "refused", "reason": "no_spot"})
            return
        now = monotonic()
        if isinstance(said, Throw):
            play = room.director.throw(me, said.yaw, now, room.members)
        else:
            play = room.director.tug(me, now, room.members)
        if play:
            room.start(play, now)
        else:
            visitor.tell({"type": "refused", "reason": f"no_{said.type}"})
        return
    message = {"type": "said", "memberId": str(me), "text": " ".join(said.text.split())}
    visitor.tell(message)  # 보낸 사람은 이것이 돌아와야 말풍선을 띄운다
    room.tell_others(me, message, only=visitor.seat.listeners)


async def _wait_close(socket: WebSocket) -> None:
    """닫으라고 한 뒤 정말 닫힐 때까지 온 말을 버린다."""
    while True:
        await socket.receive_text()
