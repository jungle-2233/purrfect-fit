"""사진에서 머리털과 귀의 윤곽을 따로 잰다. 둥글게 깎은 강아지의 머리를 너비와 높이 두 값으로만 만들면 모두 같은 공이 되고,
귀는 그 공에 묻힌다. 사진의 칸마다 어느 부위인지 보고(known_dogs.parts_of), 머리 가운데에서 본 방향마다 어디까지가 머리이고
어디서부터 귀인지 모형 크기(m)로 잰다."""

import numpy as np

from . import ndimage as nd
from .cam import Ro, proj
from .known_dogs import parts_of
from .like_photo import lab
from .shape import PARTS, step

MIDDLE = np.array([0.0, -0.195, 0.338])  # 머리 가운데
TURN = np.arange(0, 181, 10)  # 정수리에서 턱까지의 방향(도)
ROUND = np.arange(0, 360, 20)  # 귀 가운데에서 본 방향(도). 위가 0, 바깥이 90
NEAR = np.arange(0.0, 0.170, 0.002)  # 가운데에서 떨어진 거리(m)
WIDE = np.arange(0.002, 0.170, 0.004)  # 귀를 재는 칸의 옆 자리(m)
TALL = np.arange(-0.170, 0.130, 0.004)  # 위아래 자리(m)
SKULL, MUZZLE, EAR = (PARTS.index(n) for n in ("skull", "muzzle", "ear"))


def _turn(cam):
    """고개를 옆으로 돌린 정도(도)와, 카메라를 마주 보는 평면의 옆 방향과 위 방향"""
    R = Ro.from_rotvec(cam[:3]).as_matrix()
    yaw = float(np.degrees(np.arctan2(R[2, 0], R[2, 1])))
    return yaw, R[0], -R[1]


def _trust(c):
    """머리 모양을 잴 때 이 사진을 믿는 정도: 정면을 보고 얼굴이 크게 나온 사진일수록 크다"""
    yaw = abs(_turn(np.array(c["cam"]))[0])
    return float(step(45, 10, np.float32(yaw))) * min(c["sz"] / 40, 1.0)


class Photo:
    """사진 한 장. at(옆, 위)의 자리가 강아지인지, 어느 부위인지 본다. 자리는 머리 가운데에서 잰 모형의 길이(m)"""

    def __init__(self, found, cut, cam):
        self.cam = cam
        self.yaw, self.side, self.up = _turn(np.array(cam["cam"]))
        mask = nd.binary_opening(nd.binary_fill_holes(found.mask), iterations=2)
        self.mask = mask.astype(np.float32)
        seen = cut.seen[0]
        n = seen.shape[0]
        self.box = cut.box[0]
        self.cell = (self.box[2] - self.box[0]) / n
        x0, y0 = self.box[:2]
        at = np.round((np.arange(n) + 0.5) * self.cell).astype(int)
        h, w = mask.shape
        y, x = (at + y0), (at + x0)
        on = np.zeros((n, n), np.float32)
        iy, ix = (np.flatnonzero((v >= 0) & (v < m)) for v, m in ((y, h), (x, w)))
        on[np.ix_(iy, ix)] = mask[np.ix_(y[iy], x[ix])]
        here = on > 0
        if cut.parts is None:  # 머리 모양과 귀 색을 잴 때 한 번씩 보므로 남겨 둔다
            cut.parts = np.zeros((n, n, len(PARTS)), np.float32)
            cut.parts[here] = parts_of(seen[here])
        parts = cut.parts
        # 강아지의 가장자리 칸은 배경이 섞인다. 강아지인 칸만 섞어 고르게 편다
        self.dog, self.part = here, parts
        thick = np.maximum(nd.gaussian_filter(on, 0.5), 1e-3)
        self.parts = [
            nd.gaussian_filter(p, 0.5) / thick
            for p in (parts[..., SKULL] + parts[..., MUZZLE], parts[..., EAR])
        ]
        # 머리 속에서 혼자 머리가 아니라고 읽힌 칸은 메운다
        hole = nd.binary_fill_holes(sum(self.parts) > 0.5) & (sum(self.parts) <= 0.5)
        self.parts[0] = np.where(hole, 1 - self.parts[1], self.parts[0])

    def at(self, x, z):
        c = self.cam
        where = MIDDLE + x[..., None] * self.side + z[..., None] * self.up
        u, _ = proj(where.reshape(-1, 3), np.array(c["cam"]), c["f"], c["w"], c["h"])
        u = u * self.mask.shape[1] / c["w"]
        on = nd.map_coordinates(self.mask, [u[:, 1], u[:, 0]], order=1, mode="constant")
        v = (u - np.array(self.box[:2])) / self.cell - 0.5
        head, ear = (
            nd.map_coordinates(p, [v[:, 1], v[:, 0]], order=1, mode="nearest") for p in self.parts
        )
        return [p.reshape(x.shape) for p in (on > 0.5, head, ear)]

    def colors(self, image):
        """칸마다 강아지인 점들의 평균 색(빛의 세기)과, 강아지인 점의 비율"""
        n, fine = len(self.dog), 5
        h, w = self.mask.shape
        at = (np.arange(n * fine) + 0.5) * self.cell / fine
        y, x = (np.int32(at + self.box[i]) for i in (1, 0))
        on = (y[:, None] >= 0) & (y[:, None] < h) & (x >= 0) & (x < w)
        grid = np.ix_(np.clip(y, 0, h - 1), np.clip(x, 0, w - 1))
        on = (on & (self.mask[grid] > 0.5))[..., None]
        light = (np.asarray(image, np.float32)[grid] / 255) ** 2.2 * on
        light, on = (
            v.reshape(n, fine, n, fine, -1).mean((1, 3), dtype=np.float32) for v in (light, on)
        )
        return light / np.maximum(on, 1e-3), on[..., 0]


def ear_color(job, C):
    """사진에서 귀의 색이 머리(정수리, 이마, 볼) 색의 몇 배인지(빛의 세기, 세 색)와 머리의 밝기(Lab의 L), 믿는 정도.

    귀는 옆을 보고 있어 빛이 비스듬히 닿는다. 사진마다 따로 재서 가운데 값을 쓴다. 귀나 머리가 안 보이면 None"""
    seen = []
    for k, c in C.items():
        cut = job.cut[k]()
        aside = abs(_turn(np.array(c["cam"]))[0])
        trust = float(step(95, 40, np.float32(aside))) * min(c["sz"] / 30, 1.0)
        if 0 not in cut.seen or trust < 0.1:
            continue
        photo = Photo(job.found[k], cut, c)
        light, full = photo.colors(job.found[k].image)
        clear = photo.dog & (full > 0.85)
        ear, skull = (light[clear & (photo.part[..., i] > 0.6)] for i in (EAR, SKULL))
        if len(ear) >= 12 and len(skull) >= 20:
            head = np.median(skull, 0)
            times = np.log(np.maximum(np.median(ear, 0), 0.002) / np.maximum(head, 0.002))
            seen.append((trust * min(len(ear) / 40, 1.0), *times, lab(head)[0]))
    if not seen:
        return None
    w, v = np.array(seen)[:, 0], np.array(seen)[:, 1:]
    order = np.argsort(v, 0)
    half = np.cumsum(w[order], 0) >= w.sum() / 2
    mid = np.take_along_axis(v, order, 0)[half.argmax(0), np.arange(v.shape[1])]
    return np.exp(mid[:3]), float(mid[3]), float(min(w.sum(), 1.0))


def _here(photo, side):
    """사진 한 장의 한쪽을 반듯한 칸(WIDE × TALL)으로. → 머리(귀까지)인 자리, 귀인 정도"""
    x, z = np.meshgrid(WIDE, TALL, indexing="ij")
    on, head, ear = photo.at(side * x, z)
    dog = on & (head + ear > 0.5)
    return dog.astype(np.float32), np.where(on, ear, 0.0)


def reach(on, middle, turn):
    """칸(WIDE × TALL)에서 middle부터 방향마다 어디까지 이어지는지(m). on: 0.5보다 크면 그 안이다"""
    a = np.radians(turn)[:, None]
    u = (middle[0] + np.sin(a) * NEAR - WIDE[0]) / (WIDE[1] - WIDE[0])
    v = (middle[1] + np.cos(a) * NEAR - TALL[0]) / (TALL[1] - TALL[0])
    line = nd.map_coordinates(on, [np.abs(u).ravel(), v.ravel()], order=1, mode="nearest")
    off = line.reshape(u.shape) < 0.5
    # 털 사이의 작은 틈에서 멈추지 않는다
    off &= np.c_[off[:, 2:], off[:, -2:]] & np.c_[off[:, 4:], off[:, -4:]]
    return NEAR[np.where(off.any(1), off.argmax(1), len(NEAR) - 1)]


def smooth(v, wide=1.0):
    """방향마다 잰 값을 이웃한 방향과 고르게. 한 바퀴를 도는 값이다"""
    return nd.gaussian_filter1d(np.asarray(v, float), wide, mode="wrap")


def look(job, C):
    """사진에서 본 머리와 귀의 모양. 얼굴이 정면에 가까운 사진이 없으면 None
    head: 방향(TURN)마다 머리 가운데에서 머리털 끝까지(m). 귀가 시작되는 곳에서는 거기까지만
    full: 귀까지 넣은 윤곽, apart: 귀가 머리와 따로 보이는 정도(0~1), at: 귀 가운데(옆, 위), ear: 방향(ROUND)마다 귀 끝까지(m)"""
    near = sorted((-_trust(c), k) for k, c in C.items() if 0 in job.cut[k]().seen)[:3]
    weight = {k: -w for w, k in near if -w > 0.05}
    if not weight:
        return None
    dog = ear = sure = 0.0
    for k, w in weight.items():
        photo = Photo(job.found[k], job.cut[k](), C[k])
        for side in (1, -1):
            a, b = _here(photo, side)
            dog, ear = dog + w * a, ear + w * b
            # 가장 귀 같은 자리에서 얼마나 귀 같은지. 사진마다 귀의 자리가 조금씩 달라서 섞기 전에 잰다
            sure += w * float(np.sort(b.ravel())[-40:].mean())
    dog, ear, sure = (v / (2 * sum(weight.values())) for v in (dog, ear, sure))
    full = smooth(np.r_[v := reach(dog, (0.0, 0.0), TURN), v[-2:0:-1]])[: len(TURN)]
    mine = nd.binary_opening(ear > max(0.5 * ear.max(), 0.3), iterations=1)
    label, n = nd.label(mine)
    out = dict(full=full, head=full, apart=0.0, at=None, ear=None, sure=sure)
    if not n:
        return out
    size = np.bincount(label.ravel())[1:]
    mine = label == 1 + int(size.argmax())
    if size.max() < 30:  # 5cm²가 안 되는 귀는 머리털에 묻힌 것이다
        return out
    x, z = np.meshgrid(WIDE, TALL, indexing="ij")
    at = float(x[mine].mean()), float(z[mine].mean())
    around = smooth(reach(mine.astype(np.float32), at, ROUND))
    # 귀를 뺀 머리
    bare = reach(np.where(mine, 0.0, dog), (0.0, 0.0), TURN)
    bare = np.where(bare < full - 0.006, bare, full)
    apart = float(step(0.55, 0.80, np.float32(sure)))
    return out | dict(head=bare, apart=apart, at=at, ear=around)


# 사진에서 잰 윤곽보다 이만큼 바깥에서 털을 자르면 화면에서 같은 크기로 보인다(m): 머리, 귀
TIP, EAR_TIP = -0.004, 0.004


def cut(seen, ball, wide):
    """사진에서 잰 모양(look)을 3D의 머리와 귀를 깎을 모양으로. ball: 머리와 귀를 한 공으로 빗은 정도(SigLIP), wide: 머리뼈의 너비(비율)
    ball: 머리뼈에서 머리털 끝까지의 (옆, 위) 두께(m)"""
    # 비숑 대회 컷처럼 귀까지 한 공으로 빗어 세운 정도. 그러면 귀의 자국만 남는다
    puff = 0.0 if ball is None else float(step(3.6, 4.8, np.float32(ball)))
    apart = seen["apart"] * (1 - 0.75 * puff)
    full, head = seen["full"], seen["head"]
    # 귀는 머리털에서 흘러나와 밑으로 갈수록 떨어진다. 귀가 덮은 곳의 머리는 귀 밑으로 조금 더 들어가 있다
    covered = head < full - 1e-6
    top = TURN[covered.argmax()] if covered.any() else 180
    free = step(-10, 40, (TURN - top).astype(np.float32))
    head = full + (np.minimum(head + 0.008, full) - full) * apart * free
    head = smooth(np.r_[head, head[-2:0:-1]], 0.7)[: len(TURN)] + TIP
    side, top = (float(np.mean(full[i])) for i in (slice(5, 10), slice(0, 4)))
    out = dict(
        ball=[
            float(np.clip(v, 0.016, 0.085)) for v in (side + TIP - 0.045 * wide, top + TIP - 0.050)
        ],
        head=[round(float(v), 4) for v in head],
        apart=round(apart, 3) if seen["ear"] is not None else 0.0,
        ear=None,
        comb=round(1 - puff, 3),
    )
    if seen["ear"] is not None:
        out["at"] = [round(v, 4) for v in seen["at"]]
        out["ear"] = [round(float(v) + EAR_TIP, 4) for v in seen["ear"]]
    return out


def star(p, middle, turn, reach, deep):
    """방향마다 뻗은 길이가 다른 둥근 겉면까지의 거리(m). 정면에서 본 윤곽은 reach이고 앞뒤로는 deep만큼 둥글다
    turn: reach를 잰 방향(도), deep: 앞뒤 반지름(m) 하나 또는 방향마다"""
    x, y, z = (p[..., i] - middle[i] for i in range(3))
    at = np.degrees(np.arctan2(x, z))
    at = np.abs(at) if turn[-1] == 180 else at % 360
    far = np.interp(at, turn, reach)
    if np.ndim(deep):
        deep = np.interp(at, turn, deep)
    far2 = x * x + z * z + 1e-10  # 한가운데에서 0으로 나누지 않게
    e = np.sqrt(far2 / (far * far) + (y / deep) ** 2)
    return (np.sqrt(far2 + y * y) * (1 - 1 / e)).astype(np.float32)
