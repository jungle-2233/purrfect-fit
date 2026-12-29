"""칠이 끝난 3D가 화면에서 보일 색을 부위마다 미리 계산해, 사진 속 같은 부위의 색과 다른 만큼 고친다.

앞 단계들은 털 색을 짐작해 밝히고 걷어 내는데, 그 결과가 화면에서 사진과 같은 색인지는 아무도 확인하지 않았다. 그래서 밝히는
단계가 겹치면 황갈색 강아지가 희게 나왔다. 여기서는 사진과 3D를 같은 자(부위 11곳, 색 갈래)로 재어 마지막에 맞춘다."""

import logging

import numpy as np
from scipy.spatial import cKDTree

from .shape import CORES, PARTS, step
from .stand import photo_trunk, side_view, standing, trunk_of

log = logging.getLogger(__name__)

ZONES = (
    "정수리", "주둥이", "볼", "귀", "목·가슴", "등", "옆구리", "배", "다리", "발", "꼬리",
)  # fmt: skip
HEAD = 4  # ZONES의 앞 넷은 얼굴
LOW = ("배", "다리", "발")
VOTES = 24  # 사진의 칸마다 가장 닮은 칸 몇 개로 부위를 정하는지
HIDDEN = 4  # 그늘에 묻힌 털은 안 보여서, 화면의 가운데 밝기는 털마다 계산한 값의 가운데보다 이만큼(Lab의 L) 밝다. 강아지 18마리로 쟀다
SHOWN = 0.9  # 성긴 털끝은 화면에서 안 보여서, 몸통이 점으로 계산한 굵기의 이만큼으로 보인다. 강아지 23마리로 쟀다
DROP = {
    "목·가슴": 8,
    "옆구리": 11,
    "배": 22,
    "다리": 9,
}  # 온몸을 한 색으로 칠한 3D가 화면에서 등보다 어둡게 보이는 만큼(L). 강아지 23마리로 쟀다
KEY = np.array([1.0, 0.955, 0.89])  # dog.js의 해 빛깔(uKey)
TO_XYZ = np.array([[0.4124, 0.2126, 0.0193], [0.3576, 0.7152, 0.1192], [0.1805, 0.0722, 0.9505]])
WHITE = np.array([0.9505, 1.0, 1.089])
SCALE = np.array(
    [0.8, 1.0, 1.0]
)  # 털 색을 가를 때 밝기와 색기를 보는 무게. 밝기는 그늘 때문에도 달라진다


def lab(light):
    """빛의 세기(0~1, 세 색) → CIELAB. 두 색의 거리가 눈에 보이는 차이와 비슷하다"""
    t = np.asarray(light) @ TO_XYZ / WHITE
    f = np.where(t > 0.008856, np.cbrt(np.maximum(t, 1e-9)), 7.787 * t + 16 / 116)
    return np.stack(
        [116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1
    )


def unlab(color):
    """lab을 거꾸로"""
    y = (color[..., 0] + 16) / 116
    f = np.stack([y + color[..., 1] / 500, y, y - color[..., 2] / 200], -1)
    t = np.where(f > 0.20690, f**3, (f - 16 / 116) / 7.787)
    return np.clip((t * WHITE) @ np.linalg.inv(TO_XYZ), 0, 1)


def on_screen(light):
    """dog.js의 tone과 같은 식(sRGB로 바꾸기 전까지): 빛의 세기 → 화면에 나오는 세기"""
    low = light.min(-1)
    c = light - np.where(low < 0.08, low - 6.25 * low * low, 0.04)[..., None]
    top = np.maximum(c.max(-1), 1e-6)
    d = 0.24
    new = 1 - d * d / (top + d - 0.76)
    pale = (1 - 1 / (0.15 * (top - new) + 1))[..., None]
    high = c * (new / top)[..., None] * (1 - pale) + new[..., None] * pale
    return np.clip(np.where((top >= 0.76)[..., None], high, c), 0, 1)


def zones(at, up, parts):
    """자리(at), 겉면이 위를 보는 정도(up), PARTS의 비중 → ZONES의 비중. 경계에서는 두 부위가 섞인다"""
    p = dict(zip(PARTS, np.float32(parts).T, strict=True))
    x, y, z = np.abs(np.float32(at)).T[0], *np.float32(at).T[1:]
    up = np.float32(up)
    cheek = step(0.022, 0.034, x) * step(0.342, 0.328, z)
    chest = step(-0.080, -0.100, y)
    top, under = step(0.45, 0.65, up), step(-0.45, -0.65, up)
    trunk = p["torso"] * (1 - chest)
    return np.stack(
        [
            p["skull"] * (1 - cheek),
            p["muzzle"],
            p["skull"] * cheek,
            p["ear"],
            p["neck"] + p["torso"] * chest,
            trunk * top,
            trunk * (1 - top) * (1 - under),
            trunk * under,
            p["leg"],
            p["paw"],
            p["tail"],
        ],
        1,
    )


def off_screen(shown):
    """on_screen을 거꾸로: 화면에 이 세기로 나오려면 빛의 세기가 얼마여야 하는지"""
    shown = np.clip(shown, 0, 0.985)
    new = np.maximum(shown.max(-1), 1e-6)
    d = 0.24
    top = np.where(new >= 0.76, d * d / (1 - new) - d + 0.76, new)
    pale = (1 - 1 / (0.15 * (top - new) + 1))[..., None]
    c = np.maximum(shown - new[..., None] * pale, 0) / (1 - pale) * (top / new)[..., None]
    low = c.min(-1)
    return c + np.where(low < 0.04, np.sqrt(low / 6.25) - low, 0.04)[..., None]


def photo_zones(kinds, like, photo, cell):
    """사진의 칸마다 ZONES의 비중. kinds: 견준 3D 칸들의 ZONES 비중, like: 그 칸(줄)과 사진의 칸(열)이 닮은 정도,
    photo: 어느 사진의 칸인지, cell: 줄과 칸 번호"""
    # 줄과 칸을 바꿔서 고른다. 그대로 고르면 한 칸의 값이 메모리에 흩어져 있어 오래 걸린다
    best = np.argpartition(-like.T, VOTES, 1)[:, :VOTES].T
    score = np.take_along_axis(like, best, 0)
    score = np.exp((score - score.max(0)) / 0.03)
    votes = (score[..., None] * kinds[best]).sum(0) / score.sum(0)[:, None]
    smooth = np.zeros_like(votes)
    for k in np.unique(photo):  # 외딴 칸은 둘레를 따른다
        w = photo == k
        gap = ((cell[w][:, None] - cell[w][None]) ** 2).sum(-1)
        near = np.exp(-gap / (2 * 0.8**2))
        smooth[w] = near @ votes[w] / near.sum(1)[:, None]
    return smooth


def middle(color, weight):
    """비중을 준 가운데 값(색의 세 값마다)"""
    on = np.flatnonzero(weight > 0)
    if 0 < len(on) < 0.7 * len(weight):  # 한 부위의 털은 전체의 일부라, 나머지까지 줄 세우지 않는다
        color, weight = color[on], weight[on]
    order = np.argsort(color, 0)
    added = np.cumsum(weight[order], 0)
    at = (added >= added[-1] / 2).argmax(0)
    return np.take_along_axis(color, np.take_along_axis(order, at[None], 0), 0)[0]


def same_light(color, zone, photo):
    """같은 부위가 사진마다 다른 색이면(노출, 조명) 사진 전체를 밀어 가운데로 모은다"""
    names, at = np.unique(photo, return_inverse=True)
    if len(names) < 2:
        return color
    mean, sure = np.zeros((len(names), len(ZONES), 3)), np.zeros((len(names), len(ZONES)))
    for i in range(len(names)):
        w = zone[at == i]
        sure[i] = np.minimum(w.sum(0), 30) * (w.sum(0) > 3)
        for z in np.flatnonzero(sure[i]):
            mean[i, z] = middle(color[at == i], w[:, z])
    move = np.zeros((len(names), 3))
    for _ in range(20):
        now = mean + move[:, None]
        whole = (now * sure[..., None]).sum(0) / np.maximum(sure.sum(0), 1e-6)[:, None]
        both = sure * ((sure > 0).sum(0) > 1)
        move += 0.7 * (
            ((whole - now) * both[..., None]).sum(1) / np.maximum(both.sum(1), 1e-6)[:, None]
        )
    share = sure.sum(1) / sure.sum()
    return color + (move - share @ move)[at]


def same_coat(a, b):
    """두 색이 같은 털 색에 그늘만 다르게 진 것인지. 그늘은 세 색을 같은 비율로 어둡게 한다"""
    x, y = unlab(np.stack([a, b])) + 0.004
    tint = np.abs(np.log(x[[0, 2]] / x[1]) - np.log(y[[0, 2]] / y[1])).max()
    return abs(a[0] - b[0]) < 38 and tint < 0.45


def coats(color, weight):
    """털 색의 갈래(흰 털, 갈색 털, 검은 털 등). 그늘 때문에 다른 것은 나누지 않는다"""
    q = color * SCALE
    start = [int(np.argmin(((q - middle(q, weight)) ** 2).sum(1)))]
    for _ in range(2):  # 앞에서 고른 색과 가장 먼 색(외딴 칸이 아니라 상위 8%)
        far = np.min([np.linalg.norm(q - q[i], axis=1) for i in start], 0)
        start.append(int(np.argsort(far)[int(0.92 * len(far))]))
    center = q[start].astype(float)
    for _ in range(12):
        of = np.linalg.norm(q[:, None] - center[None], axis=2).argmin(1)
        center = np.stack(
            [
                middle(q[of == i], weight[of == i]) if (of == i).any() else c
                for i, c in enumerate(center)
            ]
        )
    size = np.bincount(of, weight, minlength=3)
    center = center / SCALE
    keep = []
    for i in np.argsort(-size):
        far = [np.linalg.norm((center[i] - center[j]) * SCALE) for j in keep]
        if not keep or (
            min(far) > 20
            and size[i] > 0.05 * size.sum()
            and not any(same_coat(center[i], center[j]) for j in keep)
        ):
            keep.append(int(i))
    return center[keep]


def whiteness(color, only):
    """흰 털로 볼 만한 정도(0~1): 색기가 옅고, 색기 옅은 것 가운데 가장 밝은 것에 가깝다. 역광이면 흰 털도 회색으로 찍힌다.
    only: 온몸이 흰 강아지인 정도. 그러면 짙은 그늘도 흰 털이다"""
    light, tint = np.float32(color[:, 0]), np.float32(np.hypot(color[:, 1], color[:, 2]))
    plain = step(9, 0, tint - 15 - 9 * step(75, 90, light))  # 햇빛에 날아간 흰 털은 노랗게 찍힌다
    top = light[plain > 0.3].max() if (plain > 0.3).any() else 100
    lit = step(-30, -14, light - top) * step(22, 34, light)
    return plain * np.maximum(lit, only * step(12, 20, light))


def belong(color, center):
    """색마다 갈래의 비중"""
    far = ((color[:, None] - center[None]) * SCALE) ** 2
    far = far.sum(-1)
    w = np.exp(-(far - far.min(1, keepdims=True)) / (2 * 9.0**2))
    return w / w.sum(1, keepdims=True)


def spread(color, weight):
    """가운데 값에서 보통 얼마나 떨어져 있는지(밝기, 색기)"""
    off = np.abs(color - middle(color, weight))
    off = np.stack([off[:, 0], np.hypot(off[:, 1], off[:, 2])], 1)
    return middle(off, weight)


def moves(photo, photo_zone, made, made_zone, made_weight, calm, white, only, cream=0.0):
    """3D의 털마다 색(Lab)을 얼마나 옮겨야 사진 속 같은 부위, 같은 갈래의 색이 되는지.
    calm: 둘레의 털과 섞은 3D의 색, white: 흰 털이 있는 강아지인 정도(0~1), only: 온몸이 흰 강아지인 정도,
    cream: 온몸이 크림색인 강아지인 정도"""
    seen = photo_zone.sum(1)
    some = slice(None, None, 3)  # 가운데 값은 셋 가운데 한 올만 재도 거의 같고 훨씬 빠르다
    made_, calm_, sure_ = made[some], calm[some], 3 * made_weight[some]
    weigh = made_zone[some] * sure_[:, None]
    base = [
        middle(photo, photo_zone[:, z]) - middle(made_, weigh[:, z])
        for z in range(len(ZONES))
        if photo_zone[:, z].sum() > 3 and weigh[:, z].sum() > 50
    ]
    if not base:
        return np.zeros_like(made), np.ones(len(made)), {}
    whole = np.median(base, 0)
    center = coats(photo, seen)
    alone = np.zeros(len(center), bool)
    for _ in range(
        2
    ):  # 사진의 갈래와 아주 다른 색은 사진에 작게 찍힌 무늬다(흰 가슴, 황갈색 발). 다른 털의 색으로 끌려가지 않게 둔다
        far = np.linalg.norm((calm_ + whole - center[:, None]) * SCALE, axis=2).min(0)
        odd = sure_ * step(20, 28, np.float32(far))
        if odd.sum() < 0.01 * sure_.sum():
            break
        center = np.vstack([center, middle(calm_ + whole, odd)])
        alone = np.append(alone, True)
    pale = white * whiteness(center, only)
    m = len(center)
    of_photo, of_made = belong(photo, center), belong(calm + whole, center)
    of_some = of_made[some]

    def gap(c, a, b, name=None):
        """갈래 c의 사진 색(비중 a)이 되려면 3D의 색(비중 b)을 옮길 만큼. 흰 털은 그늘에서 찍혀도 희게 두고 색기만 따른다"""
        goal, now = middle(photo, a), middle(made_, b)
        # 온몸이 같은 흰색이게 부위마다가 아니라 갈래 전체의 색기를 쓴다. 흰 털의 색기는 대개 조명이라 반만 믿고, 크림색이면 다 믿는다
        tint = np.clip((0.5 + 0.5 * cream) * center[c, 2], 1, 5 + 9 * cream)
        if name not in (None, *LOW):  # 귀나 등만 살구색인 흰 강아지
            tint += np.clip(goal[2] - center[c, 2] - 4, 0, 12)
        as_white = np.array(
            [max(goal[0], min(now[0], 88.0)), np.clip(center[c, 1], -1, 0.3 * tint), tint]
        )
        return goal * (1 - pale[c]) + as_white * pale[c] - now

    each = np.zeros((m, 3))  # 갈래마다 온몸에서 옮길 만큼
    for c in range(m):
        a, b = of_photo[:, c] * seen, of_some[:, c] * sure_
        size = min(a.sum(), b.sum() / 50)
        each[c] = 0 if alone[c] else gap(c, a, b) if size > 6 else whole
    move, told = np.zeros_like(made), {}
    for z, name in enumerate(ZONES):
        a = photo_zone[:, z, None] * of_photo
        b = weigh[:, z, None] * of_some
        has_a, has_b = a.sum(0) / max(a.sum(), 1e-6), b.sum(0) / max(b.sum(), 1e-6)
        to = each.copy()
        flat = np.zeros((m, 2))
        for c in range(m):
            size = min(a[:, c].sum(), b[:, c].sum() / 50)
            if not alone[c] and size > 2 and has_a[c] > 0.08 and has_b[c] > 0.03:
                to[c] = (size * gap(c, a[:, c], b[:, c], name) + 6 * each[c]) / (size + 6)
                if (
                    name in LOW
                ):  # 배와 다리는 사진에서 그늘에 있다. 3D에도 그늘이 지니 많이 어둡게 하지 않는다
                    to[c, 0] = max(to[c, 0], each[c, 0] - 6)
                # 3D의 얼룩이 사진보다 심하면 사진만큼만 남긴다
                flat[c] = 1 - np.clip(
                    1.1 * spread(photo, a[:, c]) / np.maximum(spread(calm_, b[:, c]), 1e-3), 0, 1
                )
        # 사진에서는 거의 한 갈래인 부위가 3D에서 다른 갈래로 칠해졌으면(흰 발이 갈색으로) 그 갈래로 옮긴다
        main = int(has_a.argmax())
        if a.sum() > 5 and b.sum() > 50:
            sure = float(step(0.70, 0.90, np.float32(has_a[main])))
            for c in range(m):
                if (
                    c != main
                    and has_b[c] > 0.05
                    and has_a[c] < 0.1
                    and not alone[c]
                    and pale[c] <= pale[main]
                ):
                    to[c] = to[c] * (1 - sure) + gap(main, a[:, main], b[:, c], name) * sure
        for c in range(m):
            off = calm - middle(calm_, b[:, c]) if flat[c].any() else 0.0
            share = (made_zone[:, z] * of_made[:, c])[:, None]
            move += share * (to[c] - off * flat[c][[0, 1, 1]])
        told[name] = to[int(has_b.argmax())].round().astype(int).tolist(), flat.round(1).tolist()
    w = int(pale.argmax())
    if (
        pale[w] > 0.5
    ):  # 다리와 발(온몸이 흰 강아지는 얼굴과 몸도)의 회색은 흰 털에 진 그늘이다. 얼굴이나 몸에도 있는 회색이면 정말 회색 털이니 둔다
        low = [ZONES.index(z) for z in LOW]
        tint = np.hypot(center[:, 1], center[:, 2])
        real = (tint < 10) & (pale < 0.5) & (center[:, 0] > 25)
        high = (of_photo * (seen - photo_zone[:, low].sum(1))[:, None]).sum(0) / seen.sum()
        if not (real & (high > 0.10)).any():
            grey = step(12, 6, np.float32(np.hypot(calm[:, 1], calm[:, 2])))
            here = made_zone[:, low].sum(1)
            grey = grey * step(28, 40, np.float32(calm[:, 0])) * (here + only * (1 - here))
            level = max(center[w, 0], middle(calm_ + move[some], of_some[:, w] * sure_)[0])
            short = min(level, 84.0) - 6 - (calm + move)[:, 0]
            move[:, 0] += pale[w] * grey * np.clip(short, 0, 45)
    log.debug("털 색 갈래 %s 흰 털 %s", center.round().tolist(), pale.round(1).tolist())
    return move, of_made[:, alone].sum(1), told


def same_photos(color, zone, photo):
    """사진마다 밝기와 빛깔이 달라 몸에 얼룩이 지지 않게, 여러 사진에 같이 나온 부위(얼굴은 따로 칠해서 뺀다)의 색을 맞춘다"""
    zone = zone.copy()
    zone[:, :HEAD] = 0
    return unlab(same_light(lab(color), zone, photo))


def sides(dogs):
    """옆모습이 찍힌 사진들(어깨와 엉덩이가 가로로 벌어져 있다). dogs: 사진마다 찾은 강아지"""
    out = []
    for k, dog in dogs.items():
        shoulder, hip = dog.points[[5, 6]].mean(0), dog.points[[11, 12]].mean(0)
        wide = np.ptp(np.flatnonzero(dog.mask.any(0)))
        if abs(shoulder[0] - hip[0]) > 0.28 * wide:
            out.append(k)
    return out


def fluff(b, root, pos, zone, photo_zone, which, dogs, bound):
    """옆모습 사진과 3D를 견줘 털 길이를 몇 배로 할지 → 털마다의 배수. 품종 표의 털 길이만 쓰면 매끈한 꼬리도 솜뭉치가 되고,
    털을 깎은 스피츠도 공처럼 둥글어진다. dogs: 사진마다 찾은 강아지, bound: 몸 털을 바꿀 수 있는 폭"""
    longer = np.ones(len(pos))
    side = sides(dogs)
    seen = np.isin(which, side)
    if seen.sum() < 60:
        return longer
    in_photo = photo_zone[seen].sum(0) / photo_zone[seen].sum()
    skin = standing(b, root)
    of = np.repeat(np.arange(len(pos)), 4)
    who, at = side_view(b, (pos[:, [2, 4, 6, 8]] + (skin - root)[:, None]).reshape(-1, 3), of, 300)
    made = zone[who[who >= 0]].sum(0) / (who >= 0).sum()
    for name, power, low, high in (("꼬리", 0.6, 0.5, 1.15), ("목·가슴", 0.4, 0.75, 1.05)):
        z = ZONES.index(name)
        k = np.clip(((in_photo[z] + 0.02) / (made[z] + 0.02)) ** power, low, high)
        log.debug("털 길이 %s 사진 %.3f 3D %.3f → %.2f배", name, in_photo[z], made[z], k)
        longer *= 1 + (k - 1) * zone[:, z]
    goal = photo_trunk([dogs[k] for k in side])
    full = trunk_of(who >= 0, *at)
    bare, _ = side_view(b, skin, np.arange(len(root)), 300)
    bare = trunk_of(bare >= 0, *at)
    if goal and full and bare:
        fur = max(full[0] - bare[0], 0.01)
        k = np.clip((max(goal / SHOWN - bare[0], 0.004) / fur) ** 0.7, *bound)
        log.debug(
            "몸통 사진 %.2f 3D %.2f 살 %.2f → 털 %.2f배", goal, full[0] * SHOWN, bare[0] * SHOWN, k
        )
        trunk = zone[:, [ZONES.index(z) for z in ("등", "옆구리", "배")]].sum(1)
        longer *= 1 + (k - 1) * trunk
    return longer


def fur_only(color):
    """개의 털에는 파란색, 초록색, 분홍색이 없다. 윤기나 그늘에 비친 하늘빛이나 풀빛이니 뺀다.
    분홍색은 어두울 때만 뺀다. 밝은 분홍은 귀 안쪽이나 콧잔등의 살일 수 있다"""
    out = color.copy()
    out[:, 1] = np.maximum(out[:, 1], -1.0)
    low = np.where(out[:, 0] < 45, 0.0, -1.5)
    out[:, 2] = np.maximum(
        out[:, 2], np.maximum(low, out[:, 1] * step(70, 55, np.float32(out[:, 0])))
    )
    return out


def zone_top(value, weight):
    """부위마다 값의 위쪽 10%가 시작되는 곳. 사진에 거의 안 나온 부위는 온몸의 값을 쓴다"""
    order = np.argsort(value)
    added = np.cumsum(np.c_[weight, weight.sum(1)][order], 0)
    top = value[order][(added >= 0.9 * added[-1]).argmax(0)]
    return np.where(added[-1, :-1] > 4, top[:-1], top[-1])


def clear_zones(light, photo_zone):
    """얼굴의 부위(주둥이는 뺀다)마다 사진에 어두운 털이 거의 없는 정도(0~1). 눈이 1할쯤 된다"""
    out = np.zeros(len(ZONES))
    for z in range(HEAD):
        if ZONES[z] != "주둥이" and photo_zone[:, z].sum() > 6:
            usual = middle(light[:, None], photo_zone[:, z])[0]
            dark = (photo_zone[:, z] * (light < usual - 32)).sum() / photo_zone[:, z].sum()
            out[z] = step(0.20, 0.13, np.float32(dark))
    return out


def gloss(calm, zone, view, up, seen, sky, photo_zone, white):
    """반들거리는 검은 털에 비친 하늘빛은 사진에서 회색이나 흰색으로 찍힌다. 앞 단계가 흰 털로 보고 칠한 곳을 찾는다 → (털마다 정도, 검은 털의 색).
    흰 털이 없는 검은 강아지이고, 사진의 그 부위가 정말 푸르스름할 때, 위를 보는 자리(up)만이다. seen: 사진 칸의 색, sky: 푸르스름한 정도"""
    size = np.maximum(photo_zone.sum(0), 1e-6)
    blue = step(0.25, 0.40, np.float32(sky @ photo_zone / size))
    dark = float(step(24, 16, np.percentile(seen[:, 0], 15)))
    black = view * step(24, 14, np.float32(calm[:, 0]))
    if dark * (1 - white) < 0.01 or black.sum() < 0.2 * view.sum():
        return np.zeros(len(calm)), calm[0]
    base = middle(calm, black)
    plain = step(15, 9, np.float32(np.hypot(calm[:, 1], calm[:, 2])))
    bright = step(8, 18, np.float32(calm[:, 0] - base[0]))
    return dark * (1 - white) * (zone @ blue) * step(-0.15, 0.15, up) * plain * bright, base


def black_ears(full, root, zone, much):
    """얼굴과 귀만 검은 품종(퍼그)은 사진 속 귀와 3D의 귀가 조금 어긋나, 귀 뒤의 목에 검은 자국이 남고 귀에는 몸 색이 묻는다.
    귀는 주둥이처럼 검게, 귀 뒤는 목의 색으로 바꾼다. much: 그런 품종인 정도(0~1)"""
    ear = zone[:, ZONES.index("귀")]
    if much < 0.01 or ear.sum() < 50:
        return full
    tint = lab(full)
    neck = middle(tint, zone[:, ZONES.index("목·가슴")])
    usual = middle(tint, ear)[0]
    much = much * float(step(15, 25, np.float32(neck[0] - usual)))
    if much == 0:
        return full
    black = min(
        middle(tint, ear * (tint[:, 0] <= usual)),
        middle(tint, zone[:, ZONES.index("주둥이")]),
        key=lambda c: c[0],
    )
    back = middle(root[:, 1:2], ear)[0]
    near = zone[:, [ZONES.index(z) for z in ("정수리", "볼", "목·가슴")]].sum(1)
    near = near * step(back - 0.003, back + 0.010, root[:, 1]) * step(0.27, 0.29, root[:, 2])
    near = near * step(10, 22, np.float32(neck[0] - tint[:, 0]))
    ear = ear * step(4, 14, np.float32(tint[:, 0] - black[0]))
    return unlab(tint + much * ((neck - tint) * near[:, None] + (black - tint) * ear[:, None]))


def even_shade(seen, photo_zone, solid):
    """한 가지 색 강아지의 사진에서 등보다 지나치게 어두운 곳을 덜 어둡게 한다. 햇빛이나 창가에서 찍으면 옆구리와 가슴이
    그늘져 다른 색 털처럼 찍힌다. 3D에도 그늘(DROP)이 지니, 그보다 더 어두운 만큼은 털 색이 아니다. solid: 한 가지 색인 정도"""
    back = photo_zone[:, ZONES.index("등")]
    if solid < 0.01 or back.sum() < 6:
        return seen
    lit, out = middle(seen, back), seen.copy()
    for name, drop in DROP.items():
        w = photo_zone[:, ZONES.index(name)]
        if w.sum() > 3:
            now = middle(seen, w)
            short = max(lit[0] - drop - now[0], 0)
            part = 0.8 * solid * short / max(lit[0] - now[0], 1e-6)
            out += w[:, None] * part * (lit - now)
    return out


def shade_stains(made, calm, seen, photo_zone, root, zone, solid):
    """한 가지 색 강아지의 목, 옆구리, 머리 옆에 홀로 거뭇한 자리는 사진 속 그늘이 묻은 것이다 → 털마다 옮길 만큼. made: 털의 색, calm: 둘레의 색"""
    move = np.zeros_like(calm)
    in_photo = lambda name: photo_zone[:, ZONES.index(name)]
    if solid < 0.01 or in_photo("목·가슴").sum() < 6:
        return move
    part = lambda name: zone[:, ZONES.index(name)]
    places = [(part(name), part(name), calm) for name in ("목·가슴", "옆구리")]
    neck, face = (
        middle(seen, in_photo(n))[0] if in_photo(n).sum() > 3 else 0 for n in ("목·가슴", "주둥이")
    )
    if neck - face < 12 and part("귀").sum() > 50:  # 얼굴만 검은 견종은 볼도 검다
        ear = middle(root[:, 1:2], part("귀"))[0]
        both, out = part("정수리") + part("볼"), np.abs(root[:, 0])
        wide = np.percentile(out[part("볼") > 0.5], 95) if (part("볼") > 0.5).any() else 0.05
        side = step(0.62 * wide, 0.74 * wide, out) * step(-0.070, -0.060, root[:, 1] - ear)
        # 몇 올만 검어도 눈에 띈다
        darker = np.where((made[:, 0] < calm[:, 0])[:, None], made, calm)
        places.append((both, both * side, darker))
    for own, where, now in places:
        if own.sum() > 50:
            usual = middle(calm, own)
            stain = solid * where * step(5, 11, np.float32(usual[0] - now[:, 0]))
            move += stain[:, None] * (usual - [3, 0, 0] - now)
    return move


def feathers(goal, seen, photo_zone, zone, root, normal, solid):
    """골든 리트리버의 가슴, 배, 다리 뒤, 꼬리 밑에 늘어진 옅은 장식 털을 칠한다. goal: 털마다 화면에 보일 색.
    한 부위의 색을 가운데 값으로만 맞추면 사진에서 넓이가 작은 옅은 털이 없어진다. 사진에 있을 때만 그 색으로 칠한다"""
    if solid < 0.01:
        return goal
    front, up = np.float32(-normal[:, 1]), np.float32(normal[:, 2])
    high = np.float32(root[:, 2])
    where = {
        "목·가슴": step(0.05, 0.60, 0.75 * front - 0.65 * up) * step(0.275, 0.235, high),
        "배": np.ones(len(root), np.float32),
        "다리": step(0.10, 0.70, -front) * step(0.06, 0.11, high),
        "꼬리": step(0.35, -0.35, up),
    }
    pale = {}
    for name in where:
        w = photo_zone[:, ZONES.index(name)]
        w, own = w * (w > 0.45), zone[:, ZONES.index(name)] > 0.5
        if (w > 0).sum() < 20 or own.sum() < 50:
            continue
        usual, top = middle(seen, w), np.percentile(seen[w > 0, 0], 80)
        light = middle(seen, w * (seen[:, 0] >= top))
        tint = np.hypot(*light[1:]) / max(np.hypot(*usual[1:]), 1)
        short = light[0] + HIDDEN - np.percentile(goal[own, 0], 90)
        sure = step(12, 20, np.float32(light[0] - usual[0])) * step(0.95, 0.75, np.float32(tint))
        pale[name] = float(sure * step(3, 12, np.float32(short))), light
    if "배" not in pale and "목·가슴" in pale:
        pale["배"] = pale["목·가슴"]
    log.debug(
        "옅은 장식 털 %s", {n: (round(k, 2), c.round().tolist()) for n, (k, c) in pale.items()}
    )
    mixed = np.random.default_rng(3).uniform(0.7, 1.0, len(root))
    for name, (sure, light) in pale.items():
        w = solid * sure * mixed * zone[:, ZONES.index(name)] * where[name]
        goal = goal + w[:, None] * (light + [HIDDEN, 0, 0] - goal)
    return goal


def hair_color(shown, light, shine):
    """화면에 shown으로 보이려면 털 색이 무엇이어야 하는지. 털 색은 1을 넘을 수 없어, 그늘진 자리는 사진만큼 밝아지지 않는다.
    그때 털 색을 그냥 자르면 빛깔이 짙어져 주황 얼룩이 지므로, 화면에 보일 색을 닿을 수 있는 만큼 어둡게 해서 다시 푼다"""

    def solve(shown, light, shine):
        need = off_screen(shown)
        return np.maximum((need - np.minimum(shine, 0.75 * need)) / light, 0.003)

    out = solve(shown, light, shine)
    over = np.flatnonzero(out.max(1) > 1)
    if len(over):
        shown, light, shine = shown[over], light[over], shine[over]
        low, high = np.zeros(len(over)), np.ones(len(over))
        for _ in range(9):
            half = (low + high) / 2
            fits = solve(shown * half[:, None], light, shine).max(1) <= 1
            low, high = np.where(fits, half, low), np.where(fits, high, half)
        out[over] = solve(shown * low[:, None], light, shine)
    return out


def fix_colors(full, light, shine, root, normal, zone, photo, white, only, cream=0.0, solid=0.0):
    """칠이 끝난 털 색(full)을 화면에서 사진과 같은 색으로 보이게 고친다.
    light: 털마다 화면에서 받는 빛(색마다), shine: 색과 상관없이 더해지는 윤기, normal: 겉면의 방향, zone: 털의 ZONES 비중.
    photo: 사진의 칸마다 (색, ZONES의 비중, 어느 사진인지)와, 사진마다 얼굴이 보이는 정도.
    white: 흰 털이 있는 강아지인 정도(0~1), only: 온몸이 흰 강아지인 정도, cream: 온몸이 크림색인 강아지인 정도,
    solid: 흰색이 아닌 한 가지 색 강아지인 정도"""
    color, photo_zone, which, face = photo
    shine = shine[:, None] * KEY
    photo_zone = photo_zone.copy()
    top = max(face.values())
    photo_zone[:, :HEAD] *= np.array([face[k] / top for k in which])[
        :, None
    ]  # 얼굴 색은 얼굴이 잘 보이는 사진을 따른다
    seen = same_light(lab(color), photo_zone, which)
    sky = step(-3, -9, np.float32(seen[:, 2]))  # 검은 털의 윤기에 비친 하늘
    blue = seen, sky, photo_zone.copy()
    if ((1 - sky) * photo_zone.sum(1)).sum() > 0.3 * photo_zone.sum():
        photo_zone *= (1 - sky)[:, None]
    seen = even_shade(fur_only(seen), photo_zone, solid)
    made = lab(on_screen(full * light + shine)) + [HIDDEN, 0, 0]
    view = np.clip(normal @ np.array([[0, 1, -1], [-1, 0, 0], [0.15, 0.15, 0.15]]), 0.05, 1).max(1)
    few = np.random.default_rng(2).permutation(len(root))[:9000]
    here = np.c_[root, normal * 0.012].astype(np.float32)
    far, near = cKDTree(here[few]).query(here, k=24, workers=CORES)
    share = np.exp(-((far / 0.010) ** 2)) + 1e-6
    calm = (made[few][near] * share[..., None]).sum(1) / share.sum(1)[:, None]
    # 얼굴 한쪽에만 있는 어두운 자리가 사진의 그 부위에는 거의 없으면 무늬가 아니라 윤곽 밖의 배경이나 그늘이다. 반대쪽 색으로 바꾼다
    other = calm[few][
        cKDTree(here[few]).query(here * np.float32([-1, 1, 1, -1, 1, 1]), workers=CORES)[1]
    ]
    lone = step(14 - 8 * only, 26 - 12 * only, np.float32(other[:, 0] - calm[:, 0])) * (
        zone @ clear_zones(seen[:, 0], photo_zone)
    )
    made, calm = (c + (other - calm) * lone[:, None] for c in (made, calm))
    # 온몸이 흰 강아지에서 둘레와 다르게 홀로 어두운 털 몇 올은 배경이 묻은 것이다. 화면이 털을 늘리면 점으로 보인다
    speck = only * step(12, 24, np.float32(calm[:, 0] - made[:, 0]))
    made = made + (calm - made) * speck[:, None]
    lit, black = gloss(calm, zone, view, normal[:, 2], *blue, white)
    lit = (lit[few][near] * share).sum(1) / share.sum(1)
    made, calm = (c + (black - calm) * lit[:, None] for c in (made, calm))
    log.debug("검은 털에 비친 하늘빛 %.3f", lit.mean())
    stain = shade_stains(made, calm, seen, photo_zone, root, zone, solid)
    made, calm = made + stain, calm + stain
    move, alone, told = moves(seen, photo_zone, made, zone, view, calm, white, only, cream)
    log.debug("사진 색에 맞춤 %s", told)
    # 갈래째 옮기다 사진에 없는 짙은 색이 되지 않게 한다. 사진에 작게 찍힌 무늬는 둔다
    vivid = zone @ zone_top(np.hypot(seen[:, 1], seen[:, 2]), photo_zone) + 3
    vivid += alone * np.maximum(np.hypot(calm[:, 1], calm[:, 2]) + 2 - vivid, 0)
    goal = fur_only(np.clip(made + move, [HIDDEN, -128, -128], [98 + HIDDEN, 127, 127]))
    goal[:, 1:] *= np.minimum(1, vivid / np.maximum(np.hypot(goal[:, 1], goal[:, 2]), vivid))[
        :, None
    ]
    goal = feathers(goal, seen, photo_zone, zone, root, normal, solid)
    out = hair_color(unlab(goal - [HIDDEN, 0, 0]), light, shine)
    if (
        only > 0.01
    ):  # 온몸이 흰 강아지의 그늘은 화면이 만든다. 털 색이 온몸보다 많이 회색이면 사진 속 그늘이 묻은 것이다
        hair = lab(out)
        grey = step(12, 6, np.float32(np.hypot(hair[:, 1], hair[:, 2])))
        grey = only * grey * step(28, 40, np.float32(hair[:, 0]))
        hair[:, 0] += grey * np.maximum(middle(hair, view)[0] - 9 - hair[:, 0], 0)
        out = unlab(hair)
    return out
