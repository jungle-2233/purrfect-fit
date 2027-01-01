"""산책 모임 들판에서 강아지끼리 노는 놀이를 정한다. 누가, 어디서, 무엇을 하고 노는지만 고른다.

움직임은 화면이 그린다. 놀이의 종류와 시작한 때만 같으면 모든 화면이 같은 모습을 그리므로,
자리를 계속 보내지 않아도 된다(frontend/src/components/dog-3d/walk/scenes.js).

보호자가 자리를 알리지 않은 강아지(접속하지 않았거나 막 들어온 강아지)의 자리도 여기서 정한다.
화면마다 따로 정하면 같은 강아지가 사람마다 다른 자리에 보인다.
"""

from collections.abc import Collection, Iterable
from dataclasses import dataclass, field
from math import cos, hypot, pi, sin
from random import Random
from typing import Any, Literal
from uuid import UUID

type Kind = Literal["sniff", "roll", "chase", "tug", "ball"]
type Spot = tuple[float, float]

# 놀이마다 걸리는 시간(초). scenes.js의 KINDS와 같아야 한다
SECONDS: dict[Kind, float] = {"sniff": 11.5, "roll": 13.6, "chase": 11, "tug": 11, "ball": 11}
PAIRS: tuple[Kind, ...] = ("sniff", "roll", "tug")  # 둘이 하는 놀이
IDLE = 2.5  # 보호자가 이만큼(초) 움직이지 않으면 강아지가 알아서 논다
REST = (1.5, 3.0)  # 놀고 나서 쉬는 시간(초)
LONG_REST = (4.0, 9.0)  # 접속하지 않은 강아지끼리 놀 때와 혼자 뒹굴 때 쉬는 시간
CROWD = 3  # 쫓아다니기는 이만큼은 모여야 한다
MOST = 5
NEAR = 6.0  # 접속한 강아지끼리는 이 안에 있어야(m) 같이 논다
APART = 1.8  # 놀이의 가운데끼리 떨어지는 거리(m)
REACH = 1.8  # 이만큼은(m) 놀이가 시작된 뒤에 모여도 늦지 않는다
SPEED = 1.7  # 놀러 뛰어오는 빠르기(m/s)
LONGEST_WAIT = 3.5  # 멀리서 오는 친구를 기다리는 가장 긴 시간(초)

type Act = Literal["nose", "yawn", "shake", "scratch"]
ACTS: tuple[Act, ...] = ("nose", "yawn", "shake", "scratch")  # 쉬면서 하는 몸짓(acts.js)
STAY = (4.0, 9.0)  # 거닐다가 한자리에 있는 시간(초)
AROUND = (0.4, 1.6)  # 거니는 자리가 자기 자리에서 떨어진 거리(m)
FIRST_RING = (0.9, 2.1)  # 처음 서는 자리가 먼저 온 강아지에게서 떨어진 거리(m)
FIRST_WAY = 1.1  # 처음에는 화면이 보는 쪽(-z)에서 이만큼(라디안) 안에 선다
ROOM = 0.9  # 다른 강아지와 이만큼은(m) 떨어져서 선다
TOO_CLOSE = 0.45  # 누가 이보다(m) 다가오면 비켜 준다


@dataclass(eq=False)
class Play:
    id: int
    kind: Kind
    dogs: list[UUID]
    x: float
    z: float
    yaw: float
    hand: int  # 도는 쪽. 1이나 -1
    starts_at: float  # 친구가 뛰어오는 동안은 지금보다 뒤다

    @property
    def ends_at(self) -> float:
        return self.starts_at + SECONDS[self.kind]

    def message(self, now: float) -> dict[str, Any]:
        """화면에 보낼 모습. 서버와 화면의 시계가 달라서 때 대신 지난 시간을 보낸다."""
        return {
            "id": self.id, "kind": self.kind, "dogs": [str(dog) for dog in self.dogs],
            "x": round(self.x, 3), "z": round(self.z, 3), "yaw": round(self.yaw, 3),
            "hand": self.hand, "ago": round(now - self.starts_at, 3),
        }  # fmt: skip


@dataclass(frozen=True)
class Stroll:
    """스스로 다니는 강아지가 갈 자리. act가 있으면 거기서 그 몸짓을 한다."""

    dog: UUID
    spot: Spot
    act: Act | None = None

    def message(self) -> dict[str, Any]:
        x, z = self.spot
        return {"memberId": str(self.dog), "x": round(x, 3), "z": round(z, 3), "act": self.act}


@dataclass
class Online:
    """보호자가 자리를 알린 강아지."""

    spot: Spot
    moved_at: float


@dataclass
class Director:
    """모임 하나의 들판에서 벌어지는 놀이들. 시간은 모두 monotonic()의 초다."""

    random: Random = field(default_factory=Random)
    plays: list[Play] = field(default_factory=list)
    online: dict[UUID, Online] = field(default_factory=dict)
    _spots: dict[UUID, Spot] = field(default_factory=dict)  # 스스로 다니는 강아지의 자리
    _homes: dict[UUID, Spot] = field(default_factory=dict)  # 그 강아지가 둘레를 거니는 자리
    _stroll_at: dict[UUID, float] = field(default_factory=dict)  # 없으면 바로 다른 자리로 간다
    _rest_until: dict[UUID, float] = field(default_factory=dict)
    _last: dict[UUID, Kind] = field(default_factory=dict)
    _count: int = 0

    def go(self, dog: UUID) -> None:
        """보호자가 나갔다. 강아지는 그 자리에 남아 스스로 다닌다."""
        self.quit(dog)
        if gone := self.online.pop(dog, None):
            self._spots[dog] = self._homes[dog] = gone.spot
            self._stroll_at.pop(dog, None)

    def move(self, dog: UUID, spot: Spot, now: float, *, is_auto: bool) -> None:
        """is_auto는 보호자가 아니라 놀이 때문에 자리가 바뀐 것이다."""
        if dog not in self.online:
            is_auto = False  # 처음 알린 자리다. 스스로 하던 놀이는 그만둔다
            self.online[dog] = Online(spot, now)
        self.online[dog].spot = spot
        if not is_auto:
            self.online[dog].moved_at = now
            self.quit(dog)

    def quit(self, dog: UUID) -> None:
        """놀이에서 뺀다. 혼자 남은 상대도 그만둔다. 화면도 같은 규칙으로 스스로 멈춘다."""
        for play in self.plays:
            if dog in play.dogs:
                alone = len(play.dogs) == 1
                for one in play.dogs:
                    self._stroll_at.pop(one, None)
                play.dogs.remove(dog)
                if alone or len(play.dogs) < 2:
                    self.plays.remove(play)
                return

    def running(self, now: float) -> list[dict[str, Any]]:
        return [play.message(now) for play in self.plays if play.ends_at > now]

    def tick(self, now: float, members: Collection[UUID]) -> list[Play]:
        """끝난 놀이를 치우고, 쉬고 있는 강아지들에게 새 놀이를 정해 준다."""
        for play in [play for play in self.plays if play.ends_at <= now]:
            self.plays.remove(play)
            for dog in play.dogs:
                is_calm = len(play.dogs) == 1 or not self._has_online(play)
                rest = LONG_REST if is_calm else REST
                self._rest_until[dog] = now + self.random.uniform(*rest)
                self._stroll_at.pop(dog, None)
        self._forget_strangers(members)
        if not self.online:
            return []
        started = []
        offline = [dog for dog in members if dog not in self.online]
        waiting = [dog for dog in self.online if self._is_idle(dog, now)]
        self.random.shuffle(waiting)
        for dog in waiting:
            if not self._find(dog):
                started.append(self._gather(dog, waiting, offline, now))
        free = [dog for dog in offline if not self._find(dog) and self._is_rested(dog, now)]
        self.random.shuffle(free)
        # 곧 친구를 부를 보호자의 강아지가 있으면 기다린다. 시작하자마자 불려 가지 않게
        is_calling = any(self._is_still(dog, now) and not self._find(dog) for dog in self.online)
        if len(free) >= 2 and not is_calling:
            started.append(self._pair_offline(free[0], free[1], now))
        return [play for play in started if play]

    def strolls(self) -> list[Stroll]:
        """스스로 다니는 강아지들이 지금 있는 자리. 놀고 있는 강아지는 뺀다."""
        return [
            Stroll(dog, spot)
            for dog, spot in self._spots.items()
            if dog not in self.online and not self._find(dog)
        ]

    def stroll(self, now: float, members: Collection[UUID]) -> list[Stroll]:
        """스스로 다니는 강아지들을 거닐게 한다. tick 다음에 부른다."""
        if not self.online:
            return []
        moved = []
        for dog in members:
            if dog in self.online or self._find(dog):
                continue
            spot = self._spots.get(dog)
            others = [at for other in members if other != dog and (at := self._spot_of(other))]
            is_crowded = spot and any(_far(spot, other) < TOO_CLOSE for other in others)
            if spot and not is_crowded and self._stroll_at.get(dog, 0) > now:
                continue
            is_staying = spot and not is_crowded and dog in self._stroll_at
            self._stroll_at[dog] = now + self.random.uniform(*STAY)
            if spot and is_staying and self.random.random() < 0.4:
                moved.append(Stroll(dog, spot, self.random.choice(ACTS)))
                continue
            self._spots[dog] = self._pick_spot(self._homes.get(dog), others)
            self._homes.setdefault(dog, self._spots[dog])
            moved.append(Stroll(dog, self._spots[dog]))
        return moved

    def _pick_spot(self, home: Spot | None, others: Iterable[Spot]) -> Spot:
        """home 둘레의 빈 자리. home이 없으면 먼저 온 강아지의 앞."""
        x, z = home or next(iter(self.online.values())).spot
        ring, middle, wide = (AROUND, 0.0, pi) if home else (FIRST_RING, pi, FIRST_WAY)
        busy = [*others, *((play.x, play.z) for play in self.plays)]
        spots = []
        for _ in range(16):
            way, far = self.random.uniform(middle - wide, middle + wide), self.random.uniform(*ring)
            spots.append((x + sin(way) * far, z + cos(way) * far))
        return max(spots, key=lambda spot: min([ROOM, *(_far(spot, other) for other in busy)]))

    def throw(self, dog: UUID, yaw: float, now: float, members: Collection[UUID]) -> Play | None:
        """공을 던진다. 던진 사람의 강아지와 쉬는 강아지들이 쫓아간다.

        이미 던진 공이 있으면 None.
        """
        if dog not in self.online or any(play.kind == "ball" for play in self.plays):
            return None
        spot = self.online[dog].spot
        dogs = [dog, *self._mates(dog, now, members, is_patient=False)][:MOST]
        self.random.shuffle(dogs)  # 맨 앞의 강아지가 공을 물어 온다
        return self._start("ball", dogs, spot, now, yaw=yaw, wait=0)

    def tug(self, dog: UUID, now: float, members: Collection[UUID]) -> Play | None:
        """줄을 꺼내 가장 가까운 강아지와 당기며 논다. 같이 할 강아지가 없으면 None."""
        if dog not in self.online:
            return None
        mates = self._mates(dog, now, members, is_patient=False)
        if not mates:
            return None
        return self._start("tug", [dog, mates[0]], self.online[dog].spot, now)

    def _forget_strangers(self, members: Collection[UUID]) -> None:
        """참가를 취소한 강아지의 자리를 치운다. 안 그러면 늦게 들어온 사람에게 계속 알린다."""
        gone = [dog for dog in self._spots if dog not in members and dog not in self.online]
        for dog in gone:
            if self._find(dog):
                continue  # 하던 놀이는 마친다. 화면도 끝까지 그린다
            for known in (self._spots, self._homes, self._stroll_at, self._rest_until, self._last):
                known.pop(dog, None)

    def _has_online(self, play: Play) -> bool:
        return any(dog in self.online for dog in play.dogs)

    def _find(self, dog: UUID) -> Play | None:
        return next((play for play in self.plays if dog in play.dogs), None)

    def _is_rested(self, dog: UUID, now: float) -> bool:
        return self._rest_until.setdefault(dog, now + self.random.uniform(*REST)) <= now

    def _is_still(self, dog: UUID, now: float) -> bool:
        return now - self.online[dog].moved_at >= IDLE

    def _is_idle(self, dog: UUID, now: float) -> bool:
        is_free = not self._find(dog) and self._rest_until.get(dog, 0) <= now
        return is_free and self._is_still(dog, now)

    def _spot_of(self, dog: UUID) -> Spot | None:
        one = self.online.get(dog)
        return one.spot if one else self._spots.get(dog)

    def _center_of(self, dogs: Iterable[UUID]) -> Spot:
        spots = [spot for dog in dogs if (spot := self._spot_of(dog))]
        return sum(x for x, _ in spots) / len(spots), sum(z for _, z in spots) / len(spots)

    def _are_near(self, dogs: Iterable[UUID]) -> bool:
        spots = [spot for dog in dogs if (spot := self._spot_of(dog))]
        return all(_far(spots[0], spot) < NEAR for spot in spots)

    def _mates(
        self, dog: UUID, now: float, members: Collection[UUID], *, is_patient: bool = True
    ) -> list[UUID]:
        """같이 놀 수 있는 강아지를 가까운 차례로. 보호자가 움직이는 강아지는 끌어오지 않는다.

        접속하지 않은 강아지끼리 하던 놀이는 그만두고 온다. is_patient가 아니면(공이나 줄을
        꺼냈으면) 쉬거나 다른 놀이를 하던 강아지도 온다.
        """
        here = self._spot_of(dog)
        if here is None:
            return []
        found = []
        for mate in members:
            if mate == dog:
                continue
            spot, play = self._spot_of(mate), self._find(mate)
            far = _far(here, spot) if spot else NEAR / 2
            if mate in self.online:
                is_ready = self._is_idle if is_patient else self._is_still
                is_free = far <= NEAR and is_ready(mate, now)
            elif play:
                is_free = not is_patient or not self._has_online(play)
            else:
                is_free = not is_patient or self._rest_until.get(mate, 0) - now < REST[1]
            if is_free:
                found.append((far, mate))
        return [mate for _, mate in sorted(found, key=lambda pair: pair[0])]

    def _gather(
        self, dog: UUID, waiting: Iterable[UUID], offline: Iterable[UUID], now: float
    ) -> Play | None:
        """가만히 있는 보호자의 강아지에게 놀 친구와 놀이를 찾아 준다."""
        mates = self._mates(dog, now, [*waiting, *offline])
        if not mates:
            if self.random.random() < 0.04:  # 혼자서는 가끔만 뒹군다. 나머지는 하품하고 몸을 턴다
                return self._start("roll", [dog], self._center_of([dog]), now)
            return None
        kinds: list[Kind] = [kind for kind in PAIRS if kind != self._last.get(dog)]
        if len(mates) + 1 >= CROWD and self._last.get(dog) != "chase":
            kinds.append("chase")
        kind = self.random.choice(kinds)
        dogs = [dog, *mates[: MOST - 1 if kind == "chase" else 1]]
        center = self._center_of([one for one in dogs if one in self.online])
        self.random.shuffle(dogs)  # 냄새를 맡기도 하고 맡게 해 주기도 한다
        return self._start(kind, dogs, center, now)

    def _pair_offline(self, one: UUID, other: UUID, now: float) -> Play | None:
        """접속하지 않은 강아지끼리도 있던 자리에서 논다."""
        known = [dog for dog in (one, other) if dog in self._spots]
        if known:
            center = self._center_of(known if self._are_near(known) else known[:1])
        else:
            near = next(iter(self.online.values())).spot
            angle = self.random.uniform(-pi, pi)
            center = (near[0] + sin(angle) * APART, near[1] + cos(angle) * APART)
        return self._start(self.random.choice(("sniff", "roll")), [one, other], center, now)

    def _clear_spot(self, center: Spot) -> Spot:
        """다른 놀이와 겹치지 않는 가까운 자리."""
        turn = self.random.uniform(-pi, pi)
        rings = [center] + [
            (center[0] + sin(turn + k * pi / 4) * far, center[1] + cos(turn + k * pi / 4) * far)
            for far in (APART * 0.6, APART, APART * 1.5, APART * 2)
            for k in range(8)
        ]
        return next(
            (
                spot
                for spot in rings
                if all(_far(spot, (play.x, play.z)) >= APART for play in self.plays)
            ),
            center,
        )

    def _start(
        self, kind: Kind, dogs: list[UUID], center: Spot, now: float,
        *, yaw: float | None = None, wait: float | None = None,
    ) -> Play:  # fmt: skip
        for dog in dogs:
            self.quit(dog)
        x, z = center if kind == "ball" else self._clear_spot(center)
        if wait is None:
            spots = [self._spot_of(dog) for dog in dogs]
            farthest = max((_far((x, z), spot) for spot in spots if spot), default=0)
            wait = min(LONGEST_WAIT, max(0.0, (farthest - REACH) / SPEED))
        self._count += 1
        play = Play(
            id=self._count, kind=kind, dogs=dogs, x=x, z=z,
            yaw=self.random.uniform(-pi, pi) if yaw is None else yaw,
            hand=self.random.choice((1, -1)), starts_at=now + wait,
        )  # fmt: skip
        self.plays.append(play)
        for dog in dogs:
            self._last[dog] = kind
            if dog not in self.online:
                self._spots[dog] = self._homes[dog] = (x, z)
        return play


def _far(a: Spot, b: Spot) -> float:
    return hypot(a[0] - b[0], a[1] - b[1])
