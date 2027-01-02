"""심은 털을 색칠하기 전에 사진과 견준다. 정면 사진에서 머리의 윤곽을 방향마다 재어, 털끝이 그보다 많이 나오거나 모자란 쪽의
털만 줄이거나 늘인다. 다시 심지 않고 이미 심은 털을 뿌리부터 줄이고 늘인다."""

import logging

import numpy as np

from . import ndimage as nd
from .cam import proj, turn
from .shape import PARTS, V, length, step

log = logging.getLogger(__name__)
HALF = np.arange(0, 141, 10)  # 머리 가운데에서 본 방향(도). 0은 정수리, 90은 옆
WAYS = np.r_[-HALF[:0:-1], HALF]
MIDDLE = V(0, -0.195, 0.338)
UNIT = 0.05  # m
TURNED = 30  # 고개가 이보다 많이 돌아가거나 숙인 사진(도)은 안 쓴다
ENOUGH = 300  # 방향마다 이보다 털이 적으면 윤곽을 못 잰다
CLOSE = 0.003  # 이만큼(m)은 어긋나도 그대로 둔다
LEAST, MOST = 0.55, 1.45  # 가장 많이 줄이고 늘이는 배수


def _reach(mask, middle, unit, lean):
    """사진의 강아지가 머리 가운데에서 방향마다 어디까지 뻗었는지(px). 사진 밖까지 이어지면 nan. lean: 고개가 기운 각도"""
    far = np.arange(0.4, 3.2, 0.02) * unit
    way = np.radians(WAYS[:, None] + np.array([-4, -2, 0, 2, 4])) + lean
    x = middle[0] + far * np.sin(way)[..., None]
    y = middle[1] - far * np.cos(way)[..., None]
    i, j = np.rint(y).astype(int), np.rint(x).astype(int)
    tall, wide = mask.shape
    inside = (i >= 2) & (j >= 2) & (i < tall - 2) & (j < wide - 2)
    out = ~inside | ~mask[i.clip(0, tall - 1), j.clip(0, wide - 1)]
    end = out.argmax(-1)
    sure = np.take_along_axis(out & inside, end[..., None], -1)[..., 0]
    return np.where(sure.all(1), np.median(far[end], 1), np.nan)


def misses(job, cams, dog, H):
    """방향(HALF)마다 사진의 윤곽이 털끝보다 얼마나 더 나갔는지(m). 음수면 털이 사진 밖으로 나왔다. 못 재면 nan.
    양쪽이 같은 쪽으로 어긋났을 때만 작은 쪽을 믿는다. 한쪽만 어긋나면 고개를 기울였거나 뒤에 몸이 비친 것이다"""
    head = H["w"][:, [PARTS.index(n) for n in ("skull", "ear")]].sum(1) > 0.5
    some = np.flatnonzero(head)
    some = some[:: max(1, len(some) // 15000)]
    root = H["root"][some]
    # 화면은 머리를 키우면서 털의 길이는 그대로 둔다
    at = dog.placed(root)[:, None] + (H["pos"][some, 4:] - root[:, None]) / dog.ratios["head"]
    rows = []
    for k, c in cams.items():
        cam, see = np.array(c["cam"]), (c["f"], c["w"], c["h"])
        face = turn(cam[:3])[2]  # 카메라가 보는 쪽
        yaw = np.degrees(np.arctan2(face[0], face[1]))
        if max(abs(yaw), np.degrees(np.arcsin(abs(face[2])))) > TURNED or c["sil"] > 0.10:
            continue
        mask = nd.binary_fill_holes(job.found[k].mask)
        size = mask.shape[1] / c["w"]
        (middle, up), depth = proj(np.stack([MIDDLE, MIDDLE + V(0, 0, UNIT)]), cam, *see)
        unit = c["f"] / depth[0] * UNIT
        lean = np.arctan2(up[0] - middle[0], middle[1] - up[1])
        d = (proj(at.reshape(-1, 3), cam, *see)[0] - middle).reshape(*at.shape[:2], 2)
        way = np.degrees(np.arctan2(d[..., 0], -d[..., 1]) - lean)
        way, far = (way + 180) % 360 - 180, np.hypot(d[..., 0], d[..., 1])
        mine = np.full(len(WAYS), np.nan)
        for i, a in enumerate(WAYS):
            r = far[np.abs(way - a) < 5]
            if len(r) > ENOUGH:
                mine[i] = np.percentile(r, 97)  # 맨 끝의 몇 올은 성겨서 눈에 안 보인다
        miss = (_reach(mask, middle * size, unit * size, lean) / size - mine) / unit * UNIT
        a, b = miss[len(HALF) - 1 :], miss[len(HALF) - 1 :: -1]
        less = np.where(np.abs(a) < np.abs(b), a, b)
        rows.append(np.where(a * b > 0, less, np.where(np.isnan(a * b), np.nan, 0.0)))
    if not rows:
        return np.full(len(HALF), np.nan)
    rows = np.array(rows)
    return np.array(
        [np.median(v[np.isfinite(v)]) if np.isfinite(v).any() else np.nan for v in rows.T]
    )


def fit(job, cams, dog, H, add=True):
    """머리털을 사진의 윤곽에 맞춘 새 털. 털이 짧은 강아지는 그대로 둔다"""
    miss = misses(job, cams, dog, H)
    log.debug("털끝에서 사진의 윤곽까지(mm) %s", (miss * 1000).round(1).tolist())
    ok = np.isfinite(miss)
    if ok.sum() < 3:
        return H
    # 목 가까이는 뒤에 비친 몸이라 늘이지 않는다. 선 귀가 있는 쪽은 귀의 크기라서 털로 메우지 않는다
    grow = HALF <= (95 if dog.kind == "drop" else 15)
    miss = np.where(ok & ((miss < 0) | (grow & add)), miss, 0.0)
    miss = np.sign(miss) * np.maximum(np.abs(miss) - CLOSE, 0)
    miss = np.convolve(np.r_[miss[1], miss, miss[-1]], (0.25, 0.5, 0.25), "valid")
    if not miss.any():
        return H
    w, root = H["w"], H["root"]
    head = w[:, [PARTS.index(n) for n in ("skull", "ear", "neck")]].sum(1)
    near = head * step(-0.085, -0.120, root[:, 1]) * step(0.255, 0.285, root[:, 2])
    tip = H["pos"][:, -1] - MIDDLE
    way = np.degrees(np.arctan2(np.abs(tip[:, 0]), tip[:, 2]))
    long = length(H["pos"][:, -1] - root)
    off = np.interp(way, HALF, miss) * dog.ratios["head"]
    k = 1 + np.clip(off / np.maximum(long, 1e-4), LEAST - 1, MOST - 1)
    k = 1 + (k - 1) * near * step(0.008, 0.016, long)
    return H | {
        "pos": (root[:, None] + (H["pos"] - root[:, None]) * k[:, None, None]).astype(np.float32),
        "len": (H["len"] * k).astype(np.float32),
    }
