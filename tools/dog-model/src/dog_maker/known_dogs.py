"""미리 만들어 둔 강아지들의 3D를 여러 방향에서 본 특징(data/known_dogs.npz)으로, 사진의 칸이 몸의 어느 자리인지 찾게 한다.

만들 때마다 그 강아지의 3D를 11번 찍어 AI로 보면 10초쯤 걸린다. 몸의 생김새는 강아지끼리 비슷해서, 미리 본 강아지 가운데
사진과 가장 닮은 셋을 골라 자리만 옮겨 와도 짝이 그만큼 잘 맞는다. 무늬까지 칠한 3D를 본 것이라 색이 비슷한 강아지가 골라진다.
"""

from functools import cache
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from .shape import CORES, PARTS, each

HOW_MANY = 3  # 한 번에 빌려 오는 강아지 수
FEW = 60_000  # 이 강아지의 털 가운데 자리를 견줄 만큼만 고른다


@cache
def _known():
    with np.load(Path(__file__).parent / "data" / "known_dogs.npz") as file:
        data = dict(file)
    data["seen"] = data["seen"].astype(np.float32) * data.pop("scale")
    data["axes"] = data["axes"].astype(np.float32)
    at = data.pop("at").astype(np.float32), data.pop("normal") / 127.0, data.pop("parts") / 255.0
    data["place"] = _place(*at).astype(np.float32)
    data["dog"] = np.repeat(np.arange(len(data["count"])), data.pop("count"))
    return data


def ready() -> None:
    _known()
    _heads()


def short(features):
    """DINOv2 특징을 known_dogs.npz와 견줄 수 있게 짧게 줄인다. 견준 값은 줄이기 전과 거의 같다"""
    return features @ _known()["axes"]


def _place(at, normal, parts):
    """자리가 얼마나 가까운지 견줄 값: 몸에서의 자리(m), 겉면의 방향, 부위"""
    return np.concatenate([at, normal * 0.02, parts * 0.05], 1)


def boxes(root, parts):
    """부위마다 그 부위의 털이 있는 네모(왼쪽은 오른쪽으로 접는다). 털이 거의 없는 부위는 nan"""
    at = np.array(root)
    at[:, 0] = np.abs(at[:, 0])
    most = parts.argmax(1)
    found = np.full((len(PARTS), 2, 3), np.nan)
    for part in range(len(PARTS)):
        sure = at[(most == part) & (parts[:, part] > 0.6)]
        if len(sure) < 30:
            sure = at[most == part]
        if len(sure) > 9:
            found[part] = np.percentile(sure, [2, 98], axis=0)
    return found


def common(root, parts, own, usual):
    """이 강아지 몸에서의 자리를 보통 크기 강아지 몸에서의 자리로. own과 usual은 부위의 네모"""
    at = np.array(root)
    at[:, 0] = np.abs(at[:, 0])
    moved = np.zeros_like(at)
    for part in np.flatnonzero(~np.isnan(own[:, 0, 0])):
        (low, high), (to_low, to_high) = own[part], usual[part]
        share = (at - low) / np.maximum(high - low, 1e-3)
        moved += parts[:, part, None] * (to_low + share * (to_high - to_low))
    moved[:, 0] *= np.where(root[:, 0] < 0, -1, 1)
    return moved


def usual(root, parts):
    """이 강아지의 털 자리를 보통 크기 강아지 몸에서의 자리로"""
    return common(root, parts, boxes(root, parts), _known()["boxes"])


def alike(turns):
    """사진의 칸마다, 미리 만들어 둔 강아지마다 가장 닮은 칸과 닮은 정도. turns: 사진을 돌린 것마다 칸들의 특징(short)"""
    known = _known()
    starts = np.flatnonzero(np.r_[True, np.diff(known["dog"]) > 0])
    each = [np.maximum.reduceat(seen @ known["seen"].T, starts, axis=1) for seen in turns]
    return max(each, key=lambda best: best.max(1).mean())


def choose(like):
    """사진과 가장 닮은 강아지들의 칸(참·거짓). like: 사진마다의 alike"""
    like = np.concatenate(like)
    chosen, best = [], np.zeros(len(like), np.float32)
    for _ in range(HOW_MANY):  # 앞에서 고른 강아지와 안 닮은 칸을 채워 줄 강아지를 고른다
        chosen.append(int(np.maximum(best[:, None], like).mean(0).argmax()))
        best = np.maximum(best, like[:, chosen[-1]])
    return np.isin(_known()["dog"], chosen)


def looks(use):
    """고른(choose) 강아지들의 칸이 어떻게 보였는지(특징)"""
    return _known()["seen"][use]


def places(use, at, normal, parts):
    """고른(choose) 강아지들의 칸마다, 이 강아지에서 그 자리에 가장 가까운 털의 번호.
    at: 이 강아지의 털을 보통 크기 강아지로 옮긴 자리(usual), normal, parts: 방향, 부위"""
    known = _known()
    few = np.random.default_rng(0).permutation(len(at))[:FEW]
    tree = cKDTree(_place(at[few], normal[few], parts[few]).astype(np.float32))
    return few[tree.query(known["place"][use], workers=CORES)[1]]


@cache
def _heads():
    """부위를 알아볼 때 견주는 칸(특징, 부위). 머리의 칸은 모두, 나머지 몸은 넷에 하나만 쓴다"""
    with np.load(Path(__file__).parent / "data" / "known_dogs.npz") as file:
        parts = file["parts"].astype(np.float32) / 255
    few = parts[:, [PARTS.index(n) for n in ("skull", "muzzle", "ear")]].sum(1) > 0.3
    few[::4] = True
    return _known()["seen"][few], parts[few]


def parts_of(seen, top=12):
    """사진의 칸마다 강아지의 어느 부위인지(PARTS 차례의 비율). seen: 칸마다의 특징(short)"""
    known, parts = _heads()
    like = seen @ known.T
    # 닮은 것을 고르는 일이 가장 오래 걸려, 칸을 나눠 여러 코어에서 한다
    rows = np.array_split(like, max(len(like) // 100, 1))
    near = np.concatenate(each(lambda some: np.argpartition(-some, top, 1)[:, :top], rows))
    close = np.take_along_axis(like, near, 1)
    weight = np.exp((close - close.max(1, keepdims=True)) * 25)
    return (parts[near] * (weight / weight.sum(1, keepdims=True))[..., None]).sum(1)
