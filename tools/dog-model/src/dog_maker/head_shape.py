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
    w, v = np.array(seen)[:, 0] ** 0.5, np.array(seen)[:, 1:]
    sure = float(min((w**2).sum(), 1.0))
    # 밝기와 색은 따로 고른다. 그늘진 사진 한 장의 푸른 기운이 섞이면 황갈색 귀가 분홍빛이 된다
    v[:, 1:3] -= v[:, :1]
    order = np.argsort(v, 0)
    half = np.cumsum(w[order], 0) >= w.sum() / 2
    mid = np.take_along_axis(v, order, 0)[half.argmax(0), np.arange(v.shape[1])]
    mid[1:3] += mid[0]
    return np.exp(mid[:3]), float(mid[3]), sure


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


def _sorted(a, b):
    i = np.argsort(a)
    return a[i], b[i]


def look(job, C):
    """사진에서 본 머리와 귀의 모양. 얼굴이 정면에 가까운 사진이 없으면 None
    head: 방향(TURN)마다 머리 가운데에서 머리털 끝까지(m). 귀가 시작되는 곳에서는 거기까지만
    full: 귀까지 넣은 윤곽, apart: 귀가 머리와 따로 보이는 정도(0~1), at: 귀 가운데(옆, 위), ear: 방향(ROUND)마다 귀 끝까지(m)"""
    near = sorted((-_trust(c), k) for k, c in C.items() if 0 in job.cut[k]().seen)[:3]
    weight = {k: -w for w, k in near if -w > 0.05}
    if not weight:
        return None
    x, z = np.meshgrid(WIDE, TALL, indexing="ij")
    dog = sure = 0.0
    ears = []
    for k, w in weight.items():
        photo = Photo(job.found[k], job.cut[k](), C[k])
        for side in (1, -1):
            a, b = _here(photo, side)
            dog = dog + w * a
            # 가장 귀 같은 자리에서 얼마나 귀 같은지. 사진마다 귀의 자리가 조금씩 달라서 섞기 전에 잰다
            sure += w * float(np.sort(b.ravel())[-40:].mean())
            label, n = nd.label(nd.binary_opening(b > 0.5, iterations=1))
            size = np.bincount(label.ravel(), minlength=n + 1)[1:]
            if not n or size.max() < 30:  # 5cm²가 안 되는 귀는 머리털에 묻힌 것이다
                continue
            one = label == 1 + int(size.argmax())
            ears.append((w, float(x[one].mean()), float(z[one].mean()), abs(photo.yaw), one))
    dog, sure = (v / (2 * sum(weight.values())) for v in (dog, sure))
    full = smooth(np.r_[v := reach(dog, (0.0, 0.0), TURN), v[-2:0:-1]])[: len(TURN)]
    out = dict(full=full, head=full, apart=0.0, at=None, ear=None, sure=sure)
    if not ears:
        return out
    # 양쪽 귀와 여러 사진의 귀는 자리가 조금씩 다르다. 그대로 겹치면 커지므로 가운데를 맞춰 겹치고, 잰 넓이만큼만 남긴다
    # 같은 사진에서는 볼에 가려 작게 보이는 귀보다 온전히 보이는 귀를 믿는다
    most = {e[3]: max(o[4].sum() for o in ears if o[3] == e[3]) for e in ears}
    w = np.array([e[0] * e[4].sum() / most[e[3]] for e in ears])
    w /= w.sum()
    at = tuple(float(w @ [e[i] for e in ears]) for i in (1, 2))
    step_ = WIDE[1] - WIDE[0]
    ear = sum(
        v
        * nd.shift(
            e[4].astype(np.float32), ((at[0] - e[1]) / step_, (at[1] - e[2]) / step_), order=1
        )
        for v, e in zip(w, ears)
    )
    size = int(sum(v * e[4].sum() for v, e in zip(w, ears)))
    mine = ear > min(float(np.sort(ear.ravel())[-size]), 0.99)
    aside = float(sum(v * step(5, 32, np.float32(e[3])) for v, e in zip(w, ears)))
    around = smooth(reach(mine.astype(np.float32), at, ROUND), 0.6)
    # 고개를 돌린 사진에서는 귀의 넓은 옆면이 보인다. 정면에서 보이는 두께로 되돌리지 않으면 건너편 귀가 턱 밑으로 튀어나온다
    a = np.radians(ROUND)
    u, v = around * np.sin(a) * (1 - 0.45 * aside), around * np.cos(a) * (1 - 0.15 * aside)
    # 옆으로 더 나와 보이는 만큼은 귀가 머리 뒤쪽에 붙어 있어서다
    lean = [
        (
            v * np.sin(np.radians(e[3])),
            (e[1] - EAR_OUT * np.cos(np.radians(e[3]))) / np.sin(np.radians(e[3])),
        )
        for v, e in zip(w, ears)
        if 12 < e[3] < 70
    ]
    back = (
        sum(v * b for v, b in lean) / sum(v for v, _ in lean) + MIDDLE[1] - EAR_Y if lean else 0.0
    )
    back = float(np.clip(back, -0.010, 0.030)) * float(step(0.0, 0.4, np.float32(aside)))
    at = at[0] + (EAR_OUT - at[0]) * aside, at[1]
    far = np.hypot(u, v)
    around = np.interp(ROUND, *_sorted(np.degrees(np.arctan2(u, v)) % 360, far), period=360)
    # 귀를 뺀 머리
    bare = reach(np.where(mine, 0.0, dog), (0.0, 0.0), TURN)
    bare = np.where(bare < full - 0.006, bare, full)
    apart = float(step(0.55, 0.80, np.float32(sure)))
    return out | dict(head=bare, apart=apart, at=at, ear=around, back=back)


def ear_end(job, C):
    """처진 귀가 어디까지 내려오는지: 귀털 끝의 높이(모형의 z, m)와 믿는 정도(0~1). 귀가 보이는 정면 사진이 없으면 None"""
    ends = []
    x, z = np.meshgrid(WIDE, TALL, indexing="ij")
    for k, c in C.items():
        trust = _trust(c)
        if trust < 0.05 or 0 not in job.cut[k]().seen:
            continue
        photo = Photo(job.found[k], job.cut[k](), c)
        for side in (1, -1):
            label, n = nd.label(_here(photo, side)[1] > 0.5)
            size = np.bincount(label.ravel(), minlength=n + 1)[1:]
            if n and size.max() >= 40:  # 6cm²가 안 되면 귀의 한 조각만 보이는 것이다
                low = np.percentile(z[label == 1 + int(size.argmax())], 6)
                ends.append((float(low) + MIDDLE[2], trust))
    if not ends:
        return None
    low, trust = np.array(sorted(ends)).T
    half = np.searchsorted(np.cumsum(trust), trust.sum() / 2)
    return float(low[half]), float(min(trust.sum() / 2, 1.0))


def ear_place(job, C):
    """처진 귀가 머리의 앞뒤 어디에 붙었는지: 귀 가운데의 자리(모형의 y, m)와 앞뒤 반폭(m), 믿는 정도(0~1). 옆모습 사진이 없으면 None"""
    found = []
    x, z = np.meshgrid(np.r_[-WIDE[::-1], WIDE], TALL, indexing="ij")
    for k, c in C.items():
        photo = Photo(job.found[k], job.cut[k](), c) if 0 in job.cut[k]().seen else None
        if photo is None or not 50 < abs(photo.yaw) < 130:
            continue
        on, _, ear = photo.at(x, z)
        label, n = nd.label(on & (ear > 0.5))
        size = np.bincount(label.ravel(), minlength=n + 1)[1:]
        if not n or size.max() < 40:
            continue
        u = x[label == 1 + int(size.argmax())]
        near = -np.sign(photo.yaw) * EAR_X  # 카메라 쪽 귀
        at = lambda v: (v - near * photo.side[0]) / photo.side[1] + MIDDLE[1]
        a, b = sorted(at(np.percentile(u, (8, 92))))
        found.append(
            (
                at(u.mean()),
                (b - a) / 2,
                min(c["sz"] / 60, 1.0) * float(step(0.09, 0.04, np.float32(c["sil"]))),
            )
        )
    if not found:
        return None
    return tuple(
        np.average(np.array(found)[:, :2], axis=0, weights=np.array(found)[:, 2] + 1e-3).tolist()
    ) + (min(sum(f[2] for f in found), 1.0),)


def chin(job, C):
    """옆모습 사진에서 주둥이 밑으로 털이 어디까지 내려오는지: 머리 가운데에서 아래로 잰 거리(m). 주둥이 밑이 비어 보이는 사진이 없으면 None"""
    found = []
    down = np.arange(0.038, 0.200, 0.001)
    for k, c in C.items():
        if not 40 < abs(_turn(np.array(c["cam"]))[0]) < 125 or c["sil"] > 0.10:
            continue
        mask = nd.binary_fill_holes(job.found[k].mask)
        tall, wide = mask.shape
        for y in (-0.235, -0.245, -0.255):
            at = np.stack([0 * down, 0 * down + y, MIDDLE[2] - down], 1)
            u, _ = proj(at, np.array(c["cam"]), c["f"], c["w"], c["h"])
            j, i = np.rint(u * wide / c["w"]).astype(int).T
            ok = (i >= 2) & (j >= 2) & (i < tall - 2) & (j < wide - 2)
            empty = ok & ~mask[i.clip(0, tall - 1), j.clip(0, wide - 1)]
            # 털 사이의 틈이 아니라 1.5cm 넘게 비어 있어야 턱 밑이다
            run = np.convolve(empty, np.ones(15), "valid") > 14.5
            if run.any():
                found.append(float(down[run.argmax()]))
    return float(np.median(found)) if len(found) > 1 else None


EAR_OUT, EAR_Y = 0.068, -0.176  # 둥글게 깎은 강아지의 귀털 가운데: 옆으로 나온 거리와 앞뒤 자리(m)
EAR_X = 0.055  # 처진 귀가 머리 가운데에서 옆으로 떨어진 거리(m)

# 사진에서 잰 윤곽보다 이만큼 바깥에서 털을 자르면 화면에서 같은 크기로 보인다(m): 머리, 귀
TIP, EAR_TIP = -0.004, 0.004
UNDER = 0.006  # 턱 밑 털은 주둥이 밑보다 이만큼 더 내려온다(m)


def cut(seen, ball, wide, chin=None):
    """사진에서 잰 모양(look)을 3D의 머리와 귀를 깎을 모양으로. ball: 머리와 귀를 한 공으로 빗은 정도(SigLIP), wide: 머리뼈의 너비(비율)
    chin: 옆모습에서 잰 턱 밑까지의 거리(chin)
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
    # 정면에서는 턱 밑으로 가슴의 털이 이어져 보여서 머리가 가슴까지 내려온 것으로 재진다. 옆모습에서 잰 턱까지만 머리로 본다
    side = float(np.mean(head[8:11]))
    usual = 0.045 + 0.30 * side  # 옆모습이 있는 강아지들의 보통 값
    low = np.clip(usual if chin is None else chin, 0.056, max(0.080, usual)) + UNDER
    a = np.radians(TURN[10:])
    head[10:] = np.minimum(head[10:], 1 / np.hypot(np.sin(a) / side, np.cos(a) / low))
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
        chin=round(float(low), 4),
    )
    if seen["ear"] is not None:
        out["at"] = [round(v, 4) for v in seen["at"]]
        out["back"] = round(seen["back"], 4)
        out["ear"] = [round(float(v) + EAR_TIP, 4) for v in seen["ear"]]
    return out


def star(p, middle, turn, reach, deep, front=None):
    """방향마다 뻗은 길이가 다른 둥근 겉면까지의 거리(m). 정면에서 본 윤곽은 reach이고 앞뒤로는 deep만큼 둥글다
    turn: reach를 잰 방향(도), deep: 앞뒤 반지름(m) 하나 또는 방향마다, front: 얼굴 쪽이 다르면 그 반지름"""
    x, y, z = (p[..., i] - middle[i] for i in range(3))
    at = np.degrees(np.arctan2(x, z))
    at = np.abs(at) if turn[-1] == 180 else at % 360
    far = np.interp(at, turn, reach)
    if np.ndim(deep):
        deep = np.interp(at, turn, deep)
    if front is not None:
        deep = np.where(y < 0, np.interp(at, turn, front), deep)
    far2 = x * x + z * z + 1e-10  # 한가운데에서 0으로 나누지 않게
    e = np.sqrt(far2 / (far * far) + (y / deep) ** 2)
    return (np.sqrt(far2 + y * y) * (1 - 1 / e)).astype(np.float32)
