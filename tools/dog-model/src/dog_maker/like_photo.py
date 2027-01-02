"""칠이 끝난 3D가 화면에서 보일 색을 부위마다 미리 계산해, 사진 속 같은 부위의 색과 다른 만큼 고친다.

앞 단계들은 털 색을 짐작해 밝히고 걷어 내는데, 그 결과가 화면에서 사진과 같은 색인지는 아무도 확인하지 않았다. 그래서 밝히는
단계가 겹치면 황갈색 강아지가 희게 나왔다. 여기서는 사진과 3D를 같은 자(부위 11곳, 색 갈래)로 재어 마지막에 맞춘다."""

import logging

import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

from . import fast, on_gpu
from . import ndimage as nd
from .shape import CORES, PARTS, nearest, rows, step
from .shape import each as each_of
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


def same_hue(color):
    """unlab과 같되, 화면이 낼 수 있는 것보다 밝고 짙은 색은 어둡게 해서 담는다. 넘친 붉은 빛만 잘리면 금빛 털이 풀빛이 된다"""
    y = (color[..., 0] + 16) / 116
    f = np.stack([y + color[..., 1] / 500, y, y - color[..., 2] / 200], -1)
    t = np.where(f > 0.20690, f**3, (f - 16 / 116) / 7.787)
    full = (t * WHITE) @ np.linalg.inv(TO_XYZ)
    return np.clip(full / np.maximum(full.max(-1, keepdims=True), 1), 0, 1)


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


@on_gpu.run
def photo_zones(kinds, like, photo, cell):
    """사진의 칸마다 ZONES의 비중. kinds: 견준 3D 칸들의 ZONES 비중, like: 그 칸(줄)과 사진의 칸(열)이 닮은 정도,
    photo: 어느 사진의 칸인지, cell: 줄과 칸 번호"""
    # 줄과 칸을 바꿔서 고른다. 그대로 고르면 한 칸의 값이 메모리에 흩어져 있어 오래 걸린다
    if on_gpu.on():
        best = on_gpu.most(like.T, VOTES).T
    else:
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
    return even_light(color, zone, photo)[0]


def even_light(color, zone, photo):
    """same_light의 색과, 칸마다 그 사진의 밝기가 다른 사진들과 동떨어진 정도(0~1).
    캄캄한 데서 찍은 사진 한 장까지 섞어 가운데로 모으면 흰 강아지가 회색이 된다. 석 장부터는 그런 사진을 빼고 가운데를 정한다"""
    names, at = np.unique(photo, return_inverse=True)
    if len(names) < 2:
        return color, np.zeros(len(color))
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
    many = sure.sum(1)
    order = np.argsort(move[:, 0])
    half = np.argmax(np.cumsum(many[order]) >= many.sum() / 2)
    odd = step(40, 55, np.abs(move[:, 0] - move[order[half], 0])) * (len(names) > 2)
    many = many * (1 - odd)
    return color + (move - many @ move / max(many.sum(), 1e-6))[at], odd[at]


def best_light(color, evened, weight, photo, white=1.0, usual_light=100.0, one=0.0):
    """색이 있는 털은 어두운 방에서 찍히면 어둡고 칙칙하다. 환하게 찍힌 사진에 맞추려면 밝기와 색을 얼마나 옮길지.
    evened: same_light를 거친 색, white: 흰 털이 있는 강아지인 정도, usual_light: 털색 이름의 보통 밝기(L), one: 한 가지 색인 정도"""
    names = np.unique(photo[weight > 0])
    if len(names) < 2:
        return np.zeros(3)
    mine = [(photo == k) & (weight > 0) for k in names]
    usual = np.array([middle(color[m], weight[m]) for m in mine])
    light = usual[:, 0]
    many = np.array([min(weight[m].sum(), 200) for m in mine])
    back = np.array([np.median((color - evened)[m], 0) for m in mine])  # 고르게 하며 옮긴 만큼
    share = many * np.exp((np.minimum(light, 62) - 62) / 8)
    # 붉은 기운만 있고 노란 기운이 없는 털은 없다. 푸른 창가 빛에 찍힌 사진이다(살구색 푸들이 연보랏빛이 된다)
    share = share * np.where(
        usual[:, 1] > 3, 0.05 + step(0.9, 1.7, usual[:, 2] / np.maximum(usual[:, 1], 1)), 1
    )
    tint = step(10, 18, np.hypot(*middle(evened, weight)[1:]))
    tint = max(tint, (1 - white) * step(8, 12, np.hypot(*(share @ usual[:, 1:] / share.sum()))))
    move = np.clip(share @ back / share.sum(), [0, -3, 0], [9, 3, 8]) * float(tint)
    # 짙은 털이 사진 한 장에서만 환한 것은 햇빛이나 플래시다. 털색 이름보다 밝아질 만큼은 옮기지 않는다(초콜릿색이 회갈색이 된다)
    room = max(usual_light - middle(evened, weight)[0], 0)
    move[0] -= one * max(move[0] - room, 0)
    return move


def sunlit(color, weight, photo):
    """쨍한 햇빛에 찍히면 볕이 드는 쪽은 하얗게 날아가고 나머지는 그늘이다. 가운데 색은 그늘 쪽이라 금빛 털이 밤색이 된다.
    색이 있는 털을 볕이 드는 쪽으로 얼마나 옮길지"""
    lift, many = 0.0, 1e-6
    for k in np.unique(photo[weight > 0]):
        m = (photo == k) & (weight > 0.3)
        tan = m & (np.hypot(color[:, 1], color[:, 2]) > 18) & (color[:, 2] > 0.8 * color[:, 1])
        if m.sum() > 60:
            many += min(m.sum(), 200)
        if m.sum() > 60 and tan.sum() > 0.3 * m.sum():
            usual, bright = np.percentile(color[tan, 0], [50, 75])
            sun = step(0.03, 0.08, np.float32((color[m, 0] > 95).mean()))
            lift += min(m.sum(), 200) * float(sun) * min(0.5 * (bright - usual), 7)
    return lift / many * np.array([1, 0, 0.5])


def dim_white(color, weight, white):
    """흰 털마저 회색으로 찍힌 사진은 온몸이 어둡게 찍힌 것이다. 흰 털은 희게 두니, 무늬도 같은 만큼 밝혀야
    시추의 황갈색 무늬가 진한 갈색이 되지 않는다. 색이 있는 털의 빛을 몇 배로 할지"""
    tint = np.hypot(color[:, 1], color[:, 2])
    pale = (tint < 13) & (color[:, 0] > 55) & (weight > 0)
    many = weight[pale].sum() / max(weight.sum(), 1e-6)
    if many < 0.08:
        return 1.0
    order = np.argsort(color[pale, 0])
    part = np.cumsum(weight[pale][order])
    lit = color[pale, 0][order][np.searchsorted(part, 0.75 * part[-1])]  # 볕이 드는 쪽의 흰 털
    want = ((88 + 16) / (min(lit, 88) + 16)) ** 3
    return 1 + (min(want, 1.6) - 1) * float(step(0.08, 0.20, many)) * white


def shaded_legs(goal, seen, photo_zone, zone):
    """흰 털과 짙은 털이 섞인 강아지의 다리와 발이 색기 없는 회색이면, 회색 털이 아니라 그늘진 땅 쪽의 흰 털이다.
    등이나 머리에도 회색이 있으면(허스키, 슈나우저) 정말 회색 털이니 둔다"""
    part = lambda table, *names: table[:, [ZONES.index(n) for n in names]].sum(1)
    tint = np.hypot(seen[:, 1], seen[:, 2])
    pale = tint < 14
    grey = pale & (seen[:, 0] > 42) & (seen[:, 0] < 78)
    top = part(photo_zone, "정수리", "등", "옆구리")
    if (photo_zone.sum(1) * (pale & (seen[:, 0] > 86))).sum() < 0.03 * photo_zone.sum():
        return goal
    if top.sum() < 10:
        return goal
    k = step(0.14, 0.06, np.float32((top * grey).sum() / top.sum())) * part(zone, "다리", "발")
    k = k * step(12, 7, np.float32(np.hypot(goal[:, 1], goal[:, 2])))
    k = k * step(46, 58, np.float32(goal[:, 0] - HIDDEN))
    out = goal.copy()
    out[:, 0] += 0.75 * k * np.maximum(84 + HIDDEN - goal[:, 0], 0)
    return out


def same_coat(a, b):
    """두 색이 같은 털 색에 그늘만 다르게 진 것인지. 그늘은 세 색을 같은 비율로 어둡게 한다"""
    x, y = unlab(np.stack([a, b])) + 0.004
    tint = np.abs(np.log(x[[0, 2]] / x[1]) - np.log(y[[0, 2]] / y[1])).max()
    return abs(a[0] - b[0]) < 38 and tint < 0.45


def coats(color, weight, greyish=False):
    """털 색의 갈래(흰 털, 갈색 털, 검은 털 등). 그늘 때문에 다른 것은 나누지 않는다.
    greyish: 흰 털 말고 다른 색 털도 뚜렷한 강아지인지(온몸이 회색이거나 무늬가 있다). 그런 강아지의 어두운 털은 그늘이 아니라 다른 색 털이다"""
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
    if greyish and len(keep) == 1:
        # 흰 털과 다른 색 털 사이의 중간 밝기가 가장 많으면 둘 다 그 색에 묶여 온몸이 희게 된다(베들링턴 테리어, 갈색 무늬 시추)
        a, b = sorted(set(range(3)) - set(keep), key=lambda i: -size[i])
        apart = np.linalg.norm((center[a] - center[b]) * SCALE) > 20
        if apart and size[b] > 0.12 * size.sum() and not same_coat(center[a], center[b]):
            # 그 중간 밝기에 색기가 뚜렷하면 그것도 털 색이다(흰 몸, 검은 귀에 연갈색 무늬인 시추)
            keep = [*(keep if np.hypot(*center[keep[0], 1:]) > 8 else ()), a, b]
    return center[keep]


def glare(color, main):
    """한 가지 색 강아지에서, 다른 털 색이 아니라 빛에 날아간 자리인지: 밝고 색기가 옅지만 흰 털만큼 색이 없지는 않다"""
    tint = lambda c: np.hypot(c[..., 1], c[..., 2])
    return (color[..., 0] > main[0] + 8) & (tint(color) > 14) & (tint(color) < 1.15 * tint(main))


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


def moves(
    photo,
    photo_zone,
    made,
    made_zone,
    made_weight,
    calm,
    white,
    only,
    cream=0.0,
    solid=0.0,
    greyish=False,
):
    """3D의 털마다 색(Lab)을 얼마나 옮겨야 사진 속 같은 부위, 같은 갈래의 색이 되는지.
    calm: 둘레의 털과 섞은 3D의 색, white: 흰 털이 있는 강아지인 정도(0~1), only: 온몸이 흰 강아지인 정도,
    cream: 온몸이 크림색인 강아지인 정도, solid: 흰색이 아닌 한 가지 색 강아지인 정도,
    greyish: 흰 털 말고 다른 색 털도 뚜렷한 강아지인지"""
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
    center = coats(photo, seen, greyish)
    if solid > 0.5:
        center = center[~glare(center, center[0])]
    alone = np.zeros(len(center), bool)
    for _ in range(
        2
    ):  # 사진의 갈래와 아주 다른 색은 사진에 작게 찍힌 무늬다(흰 가슴, 황갈색 발). 다른 털의 색으로 끌려가지 않게 둔다
        far = np.linalg.norm((calm_ + whole - center[:, None]) * SCALE, axis=2).min(0)
        odd = sure_ * step(20, 28, np.float32(far))
        if odd.sum() < 0.01 * sure_.sum():
            break
        more = middle(calm_ + whole, odd)
        if solid > 0.5 and glare(more, center[0]):
            break
        center = np.vstack([center, more])
        alone = np.append(alone, True)
    pale = white * whiteness(center, only)
    warm = max(cream, solid)
    m = len(center)
    of_photo, of_made = belong(photo, center), belong(calm + whole, center)
    of_some = of_made[some]

    def gap(c, a, b, name=None):
        """갈래 c의 사진 색(비중 a)이 되려면 3D의 색(비중 b)을 옮길 만큼. 흰 털은 그늘에서 찍혀도 희게 두고 색기만 따른다"""
        goal, now = middle(photo, a), middle(made_, b)
        # 온몸이 같은 흰색이게 부위마다가 아니라 갈래 전체의 색기를 쓴다. 흰 털의 색기는 대개 조명이라 반만 믿고, 크림색이면 다 믿는다
        # 옅은 털도 그 강아지의 한 가지 색이면 다 믿는다. 색기는 그늘에서 밝기와 같은 비율로 옅어지니, 옮길 밝기에 맞춰 되돌린다
        tint = (0.5 + 0.5 * warm) * center[c, 2]
        tint *= 1 + warm * max((max(goal[0], min(now[0], 88.0)) + 16) / (center[c, 0] + 16) - 1, 0)
        tint = np.clip(tint, 1, 5 + 17 * warm)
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

    def zone_moves(z):
        """부위 z에서 갈래마다 옮길 만큼(to), 고르게 할 정도(flat), 고르게 할 때의 가운데 색(usual)"""
        name = ZONES[z]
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
        usual = [middle(calm_, b[:, c]) if flat[c].any() else None for c in range(m)]
        return to, flat, usual, int(has_b.argmax())

    found = each_of(zone_moves, range(len(ZONES)))

    def move_of(at):
        move = np.zeros_like(made[at])
        for z, (to, flat, usual, _) in enumerate(found):
            for c in range(m):
                off = calm[at] - usual[c] if usual[c] is not None else 0.0
                share = (made_zone[at, z] * of_made[at, c])[:, None]
                move += share * (to[c] - off * flat[c][[0, 1, 1]])
        return move

    move = rows(move_of, len(made))
    told = {
        name: (to[most].round().astype(int).tolist(), flat.round(1).tolist())
        for name, (to, flat, _, most) in zip(ZONES, found)
    }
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
    """사진마다 밝기와 빛깔이 달라 몸에 얼룩이 지지 않게, 여러 사진에 같이 나온 부위(얼굴은 따로 칠해서 뺀다)의 색을 맞춘다
    → (맞춘 색, 혼자 캄캄하거나 환한 사진의 칸인 정도)"""
    zone = zone.copy()
    zone[:, :HEAD] = 0
    color, odd = even_light(lab(color), zone, photo)
    return unlab(color), odd


def sides(dogs):
    """옆모습이 찍힌 사진들(어깨와 엉덩이가 가로로 벌어져 있다). 앞에서 찍어 엉덩이가 안 보이는 사진(바셋하운드)은
    엉덩이 자리가 엉뚱하게 찍히니 뺀다. dogs: 사진마다 찾은 강아지"""
    out = []
    for k, dog in dogs.items():
        shoulder, hip = dog.points[[5, 6]].mean(0), dog.points[[11, 12]].mean(0)
        wide = np.ptp(np.flatnonzero(dog.mask.any(0)))
        if abs(shoulder[0] - hip[0]) > 0.28 * wide and dog.scores[[11, 12]].max() > 0.25:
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
        # 목도리 털과 몸 털의 길이가 갑자기 달라지면 어깨에 턱이 진다
        mane = zone[:, ZONES.index("목·가슴")] > 0.5
        if mane.any():
            end = np.quantile(root[mane, 1], 0.95)
            trunk = trunk * step(-0.03, 0.09, root[:, 1] - end)
        longer *= 1 + (k - 1) * trunk
    return longer


def whole_patches(full, root, zone, much):
    """몸을 옆에서 찍은 사진이 없으면 무늬가 몸 어디에 있는지는 짐작이다. 짐작이 털마다 엇갈려 잔 얼룩이 되지 않게,
    둘레에 더 많은 색 쪽으로 모아 큰 무늬로 만든다. much: 얼마나 모을지(0~1)"""
    body = zone[:, HEAD + 1 :].sum(1)
    who = np.flatnonzero(body > 0.02)
    if much <= 0 or len(who) < 200:
        return full
    pick = who[:: max(1, len(who) // 4000)]
    log_ = np.log(full + 2e-3)
    white = step(38, 62, lab(full)[:, 0])
    some = cKDTree(root[pick])
    near = np.exp(-(((root[pick][:, None] - root[pick][None]) ** 2).sum(-1)) / (2 * 0.032**2))
    share = near @ white[pick] / near.sum(1)
    mean = [
        (near * w_) @ log_[pick] / np.maximum(near @ w_, 1e-6)[:, None]
        for w_ in (white[pick] + 1e-4, 1 - white[pick] + 1e-4)
    ]
    far = step(0.5, 1.1, np.abs(mean[0] - mean[1]).mean(1))  # 두 색이 뚜렷이 다를 때만
    d, i = some.query(root[who], k=6, workers=CORES)
    w_ = np.exp(-((d / 0.008) ** 2)) + 1e-6
    w_ /= w_.sum(1, keepdims=True)
    share, light, dark, far = (
        (w_[..., None] * v[i]).sum(1) for v in (share[:, None], *mean, far[:, None])
    )
    was = white[who][:, None]
    goal = step(0.38, 0.62, share)
    fixed = goal * light + (1 - goal) * dark
    fixed += 0.4 * (log_[who] - was * light - (1 - was) * dark)  # 털마다의 결은 남긴다
    k = much * far * body[who][:, None]
    log.debug("몸의 잔 얼룩을 모음 %.2f", float((k[:, 0] * np.abs(goal - was)[:, 0]).mean()))
    out = full.copy()
    out[who] = np.exp(log_[who] * (1 - k) + fixed * k) - 2e-3
    return np.clip(out, 0.002, 1)


def fur_only(color, solid=0.0):
    """개의 털에는 파란색, 초록색, 분홍색이 없다. 윤기나 그늘에 비친 하늘빛이나 풀빛이니 뺀다.
    분홍색은 어두울 때만 뺀다. 밝은 분홍은 귀 안쪽이나 콧잔등의 살일 수 있다.
    금빛 털은 붉은 기운도 함께 있다. 붉은 기운 없이 노랗기만 한 것은 전등 빛이다(어두운 방의 흰 말티즈).
    solid: 흰 털이 없는 한 가지 색 강아지인 정도. 그런 강아지에서 노랗기만 한 것은 햇빛에 하얗게 날아가던 제 털이다"""
    out = color.copy()
    out[:, 1] = np.maximum(out[:, 1], -1.0)
    low = np.where(out[:, 0] < 45, 0.0, -1.5)
    out[:, 2] = np.maximum(
        out[:, 2], np.maximum(low, out[:, 1] * step(70, 55, np.float32(out[:, 0])))
    )
    out[:, 2] = np.minimum(out[:, 2], 12 + 3.5 * np.maximum(out[:, 1] + 1, 0) + 60 * solid)
    return out


def burnt(light, color, weight, solid):
    """햇빛이 세면 사진에서 빨강이 먼저 끝까지 차서, 주황 털의 밝은 곳이 노랗게 찍힌다. 한 가지 색 강아지면 그 자리의 붉은 기운을
    덜 밝은 털에서 가져온다. light: 사진의 색(빛의 세기), color: 같은 색(Lab), solid: 흰 털이 없는 한 가지 색 강아지인 정도"""
    fine = (light[:, 0] < 0.8) & (color[:, 0] > 30) & (color[:, 2] > 5) & (weight > 0)
    if solid < 0.05 or fine.sum() < 30:
        return color
    red = np.median(color[fine, 1] / color[fine, 2])
    full = solid * step(0.80, 0.97, np.float32(light[:, 0]))
    out = color.copy()
    out[:, 1] += full * np.maximum(red * color[:, 2] - color[:, 1], 0)
    return out


def not_red(color):
    """털은 붉어도 주황이나 갈색이다. 노란 기운보다 붉은 기운이 훨씬 센 것은 비친 혀나 어두운 사진의 불빛이다"""
    out = color.copy()
    # 아주 짙은 갈색은 조금만 붉어도 화면에서 자줏빛으로 보인다
    much = 0.8 - 0.45 * step(34, 14, np.float32(out[:, 0] - HIDDEN))
    out[:, 1] = np.minimum(out[:, 1], much * np.maximum(out[:, 2], 0) + 5 * much)
    return out


def no_skin(light, head):
    """흰 강아지의 얼굴 털(head, 귀는 뺀다)에 비친 분홍을 뺀다. 입꼬리나 눈가의 살이 비친 것이지 털 색이 아니다.
    눈물 자국은 분홍보다 누렇고, 크림색 털은 얼굴의 가운데 색부터 누레서 그대로 둔다"""
    if head.sum() < 100:
        return light
    color = lab(light[head])
    usual = np.median(color, 0)
    white = float(
        step(86, 93, np.float32(usual[0])) * step(10, 6, np.float32(np.hypot(usual[1], usual[2])))
    )
    red = step(3.0, 6.5, color[:, 1]) * step(0.60, 0.85, color[:, 1] / np.maximum(color[:, 2], 1))
    color += (white * red)[:, None] * (usual - color) * [0.6, 0.9, 0.9]
    out = light.copy()
    out[head] = unlab(color)
    return out


def ear_color(full, glow, ear, skull, seen):
    """처진 귀가 사진에서 머리보다 짙은 만큼 3D의 귀도 짙게(또는 옅게) 한다. seen: head_shape.ear_color의 답

    칠하는 동안 귀의 짙은 색은 옆에서 받는 빛의 그늘로 보고 지워질 때가 많아, 귀가 머리털과 한 색이 된다.
    glow: 털마다 화면에서 받는 빛, ear: 털마다 귀인 정도, skull: 정수리와 볼의 털인지"""
    if seen is None or (ear > 0.6).sum() < 200 or skull.sum() < 200:
        return full
    times, head, sure = seen
    at = ear > 0.3
    made = lab(full[at] * glow[at])
    core = ear[at] > 0.6
    face = np.median(on_screen(full[skull] * glow[skull]), 0)
    gap = lab(face * times) - lab(face)
    face = lab(face)
    each = lab(on_screen(full[at] * glow[at])) - face
    now = np.median(each[core], 0)
    # 사진마다 빛의 방향이 달라, 이만큼까지는 털 색이 다른 것으로 치지 않는다. 색기는 같고 어둡기만 하면 그늘일 때가 많다
    shade = 14 - 9 * float(step(2, 6, np.float32(np.hypot(*gap[1:]))))
    want = np.sign(gap) * np.maximum(np.abs(gap) - [shade, 1, 1], 0)
    # 짙은 귀는 붉은 만큼 누렇기도 하다. 붉기만 한 것은 그늘에 푸른 하늘빛이 섞였거나 속살이 비친 것이라, 그대로 옮기면 분홍 귀가 된다
    want[1] = min(want[1], 1 + 0.8 * max(want[2], 0))
    off = want - now
    # 까만 털의 밝기는 번쩍임이 정하고, 밝은 쪽으로는 햇빛에 바랜 귀일 때가 많다
    w = sure * float(step(22, 38, np.float32(head)))
    w = w * float(step(3, 8, np.float32(-off[0])) if off[0] < 0 else 0.8 * step(10, 18, off[0]))
    goal = np.clip(off, [-26, -8, -14], [10, 8, 14]) * 0.85 * w
    # 밝기는 맞아도 사진보다 훨씬 덜 누런 갈색 귀는 자줏빛으로 보인다. 그때는 색만 옮긴다
    purple = sure * float(step(6, 11, np.float32(off[2])))
    hue = np.clip(off[1:], [-16, 0], [3, 20]) * 0.85 * purple
    goal[1:] = np.where(np.abs(hue) > np.abs(goal[1:]), hue, goal[1:])
    part = step(0.35, 0.65, np.float32(ear[at]))
    # 귀의 한쪽만 색이 틀렸을 때가 많다(끝만 희게 칠해진 시추의 귀). 이미 사진의 색에 가까운 털은 그대로 둔다
    far = max(float(np.linalg.norm(off)), 1e-3)
    part = (part * step(1.0, 0.3, np.float32((each - now) @ off / far**2)))[:, None]
    move = goal.copy()
    for _ in range(
        2
    ):  # 화면은 어두운 색을 더 어둡게 보여 줘서, 보이는 차이가 goal만큼이 되게 맞춘다
        shown = np.median(lab(on_screen(unlab(made[core] + move))), 0) - face - now
        move += 0.9 * (goal - shown)
    log.debug("귀 색 사진 %s, 3D %s, 옮김 %s", gap.round(1), now.round(1), move.round(1))
    made += move * part
    made[:, 0] = np.maximum(made[:, 0], 5)
    out = full.copy()
    out[at] = np.clip(unlab(made) / np.maximum(glow[at], 1e-3), 0, 1)
    return out


def ear_shade(at, ear, other):
    """처진 귀가 덮은 자리 둘레에 지는 그늘의 세기(0~1). at은 털마다 겉면 가까운 점, other는 귀가 아닌 머리와 목의 털이다.

    같은 색 털끼리는 그늘이 없으면 귀가 머리털에 섞여 안 보인다. 귀가 붙은 위쪽은 머리와 이어져 있어 그늘이 없다
    """
    out = np.zeros(len(at), np.float32)
    flap = at[ear]
    if len(flap) < 200:
        return out
    top, tip = np.percentile(flap[:, 2], [96, 3])
    i = np.flatnonzero(other & (at[:, 2] < top) & (at[:, 2] > tip - 0.016))
    far, j = cKDTree(flap).query(at[i], distance_upper_bound=0.016)
    hit = np.isfinite(far)
    i, far = i[hit], far[hit]
    below = step(top - 0.10 * (top - tip), top - 0.40 * (top - tip), at[i, 2])
    out[i] = step(0.015, 0.003, far.astype(np.float32)) * below
    return out


def deep_red(goal, seen, weight, solid):
    """붉은 갈색 단색 털(아이리시 세터)은 윤기가 많아서 사진의 가운데 색이 실제 털 색보다 밝고 연하다. 윤기가 덜한 쪽 색에 맞춘다"""
    on = weight > 0.3
    if solid < 0.05 or on.sum() < 50:
        return goal
    light = seen[on, 0]
    red = float(step(24, 34, np.float32(np.median(np.hypot(seen[on, 1], seen[on, 2])))))
    hue = np.median(seen[on, 1]) / max(np.median(seen[on, 2]), 1)
    red *= float(step(0.50, 0.68, np.float32(hue)))  # 골든 리트리버는 진하지만 붉지 않다
    # 몸의 셋 중 하나가 금빛이면 붉은 단색이 아니다(주황 포메라니안). 등만 더 붉어져 띠가 생긴다
    each = seen[on, 1] / np.maximum(seen[on, 2], 1)
    red *= float(step(0.46, 0.55, np.float32(np.percentile(each, 30))))
    much = solid * red * step(10, 24, goal[:, 0])
    out = goal.copy()
    out[:, 0] -= much * min(0.6 * (np.median(light) - np.percentile(light, 25)), 10)
    out[:, 1:] *= (1 + 0.12 * much)[:, None]
    return out


def soft_back(goal, zone, solid):
    """한 가지 색 강아지의 등과 옆구리는 목과 다리보다 조금만 어둡고 붉게 둔다. 사진에서는 색이 서서히 바뀌지만
    3D에서는 목과 허벅지의 긴 털이 그 위를 덮어 곧은 경계가 생기고, 그 사이로 등의 색이 붉은 띠처럼 보인다"""
    around = zone[:, ZONES.index("목·가슴")] + zone[:, ZONES.index("다리")] > 0.6
    if solid < 0.05 or around.sum() < 50:
        return goal
    near = np.median(goal[around], 0)
    tint = np.hypot(near[1], near[2])
    # 색 없이 검은 등은 무늬다(에어데일테리어, 요크셔테리어)
    back = (
        solid
        * step(12, 20, np.float32(tint))
        * (zone[:, ZONES.index("등")] + zone[:, ZONES.index("옆구리")])
    )
    back = back * step(0.6, 0.85, np.hypot(goal[:, 1], goal[:, 2]) / max(tint, 1))
    out = goal.copy()
    out[:, 0] += back * 0.6 * np.maximum(near[0] - 5 - goal[:, 0], 0)
    out[:, 1] -= back * 0.6 * np.maximum(goal[:, 1] - near[1] - 2, 0)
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


def black_ears(full, root, zone, much, eye):
    """얼굴과 귀만 검은 품종(퍼그)은 사진 속 귀와 3D의 귀가 조금 어긋나, 귀 뒤의 목에 검은 자국이 남고 귀에는 몸 색이 묻는다.
    귀는 주둥이처럼 검게, 귀 뒤는 목의 색으로, 눈과 귀 사이의 관자놀이는 이마의 밝은 털 색으로 바꾼다.
    much: 그런 품종인 정도(0~1), eye: 눈의 자리"""
    ear = zone[:, ZONES.index("귀")]
    if much < 0.01 or ear.sum() < 50:
        return full
    tint = lab(full)
    neck = middle(tint, zone[:, ZONES.index("목·가슴")])
    ink = np.concatenate([tint[ear > 0.5], tint[zone[:, ZONES.index("주둥이")] > 0.5]])
    # 늘 검은 귀라서 사진에 회색이나 갈색으로 찍혔어도 검게 둔다. 짙기는 얼굴의 가장 짙은 털을 따른다
    black = np.float32([np.clip(np.percentile(ink[:, 0], 10), 12, 26), 1, 1])
    # 귀에 몸 색이 많이 묻었어도 검은 털이 보이기만 하면 검은 귀다
    much = much * float(step(15, 25, np.float32(neck[0] - black[0])))
    if much == 0:
        return full
    back = middle(root[:, 1:2], ear)[0]
    near = zone[:, [ZONES.index(z) for z in ("정수리", "볼", "목·가슴")]].sum(1)
    near = near * step(back - 0.003, back + 0.010, root[:, 1]) * step(0.27, 0.29, root[:, 2])
    near = near * step(10, 22, np.float32(neck[0] - tint[:, 0]))
    ear = ear * step(4, 14, np.float32(tint[:, 0] - black[0]))
    top = zone[:, ZONES.index("정수리")] + zone[:, ZONES.index("볼")]
    brow = middle(tint, top * (tint[:, 0] >= middle(tint, top)[0]))
    side = np.abs(root[:, 0]) - eye[0]
    side = side + 0.014 * step(
        0.014, 0.024, root[:, 2] - eye[2]
    )  # 이마 위쪽은 귀 끝이 더 안까지 걸린다
    side = top * step(0.006, 0.014, side) * step(-0.012, 0.0, root[:, 2] - eye[2]) * (1 - near)
    side = side * step(8, 20, np.float32(brow[0] - tint[:, 0]))
    tint += much * (brow - tint) * side[:, None]
    return unlab(tint + much * ((neck - tint) * near[:, None] + (black - tint) * ear[:, None]))


def dark_ear(full, ear):
    """처지거나 접힌 귀는 대개 한 색이다. 짙은 귀의 한쪽만 훨씬 밝으면 귀 너머의 목이 찍힌 것이다(세인트버나드, 퍼그)

    귀가 거의 다 갈색인데 색 없는 흰 털이 조금 끼었으면 귀의 짙기가 고르지 않아도 그 흰 털은 목이다(비글).
    """
    at = np.flatnonzero(ear > 0.3)
    core = ear[at] > 0.6
    if core.sum() < 50:
        return full
    color = lab(full[at])
    dark = np.median(color[color[:, 0] <= np.percentile(color[core, 0], 30)], 0)
    share = float((color[core, 0] < dark[0] + 14).mean())
    edge = step(0.35, 0.6, np.float32(ear[at]))
    k = step(10, 22, color[:, 0] - dark[0]) * edge
    k = k * float(step(60, 48, np.float32(dark[0])) * step(0.30, 0.44, np.float32(share)))
    mid = np.median(color[core], 0)
    deep = float(np.hypot(mid[1], mid[2]))
    pale = step(10, 22, color[:, 0] - mid[0])
    pale = pale * step(0.60, 0.35, np.hypot(color[:, 1], color[:, 2]) / max(deep, 1.0))
    few = step(0.30, 0.18, np.float32(pale[core].mean()))
    brown = float(step(12, 18, np.float32(deep)) * step(65, 52, np.float32(mid[0])))
    pale = pale * edge * brown * few * (1 - k)
    log.debug(
        "짙은 귀 %s 비율 %.2f, 고친 털 %.2f, 흰 털 %.3f",
        dark.round(),
        share,
        float(k.mean()),
        float(pale.mean()),
    )
    out = full.copy()
    fixed = color + (mid + 0.15 * (color - mid) - color) * (0.9 * pale)[:, None]
    out[at] = unlab(fixed + (dark + 0.15 * (color - dark) - fixed) * (0.9 * k)[:, None])
    return out


def lone_dark(full, near, ring):
    """near: 귀뿌리의 털, ring: 그 둘레의 털. 둘레가 다 희끗한데 귀뿌리만 거뭇하면 털 색이 아니라
    사진 속 귓구멍의 그늘이나 목줄이다"""
    if near.sum() < 30 or ring.sum() < 30:
        return full
    color, around = lab(full[near]), lab(full[ring])
    low = np.percentile(around[:, 0], 15)
    pale = step(58, 72, np.float32(low)) * step(
        20, 13, np.float32(np.hypot(*np.median(around, 0)[1:]))
    )
    # 그늘은 색기가 없다. 흰 목 위의 갈색 귀(폭스테리어)는 털 색이다
    grey = step(16, 9, np.float32(np.hypot(color[:, 1], color[:, 2])))
    k = (step(low - 3, low - 14, color[:, 0]) * pale * grey)[:, None]
    out = full.copy()
    out[near] = unlab(color + (np.median(around, 0) - color) * k)
    return out


def plain_black(full, photo, much):
    """온몸이 검은 강아지. 보랏빛이나 푸른빛으로 찍힌 검은 털에서 푸른 기운만 덜면 붉은 기운이 남아 밤색이 된다(뉴펀들랜드).
    photo: 사진 칸의 Lab 색, much: 온몸이 검은 강아지인 정도(0~1)"""
    cold = float(step(2.5, 0.0, np.float32(np.median(photo[:, 2])))) if len(photo) else 0.0
    if much * cold < 0.05:
        return full
    color = lab(full)
    tint = np.hypot(color[:, 1], color[:, 2])
    color[:, 1:] *= (1 - much * cold * (1 - np.minimum(1, 2.5 / np.maximum(tint, 1e-3))))[:, None]
    return unlab(color).astype(full.dtype)


def no_green(full, warm=0.0):
    """초록빛 털은 없다. 흰 털에 비친 풀빛이 입가에 누르스름한 초록 얼룩으로 남은 것을 덜어 낸다(그레이트 피레니즈)
    warm: 흰색이 아닌 한 가지 색(크림색도) 강아지인 정도. 그러면 흰 털의 얼룩이 아니다"""
    color = lab(full)
    # 크림색과 금빛 털은 노란 기운의 5분의 1 넘게 붉다
    green = step(0.14, 0.02, color[:, 1] / np.maximum(color[:, 2], 1)) * step(5, 10, color[:, 2])
    green = green * step(35, 55, color[:, 0])
    if not (green > 0.05).any() and not (color[:, 2] > 17).any():
        return full
    # 털의 많은 곳이 이렇고 흰 강아지도 아니면 얼룩이 아니라 크림색이나 황금색 털이 푸르스름하게 찍힌 것이다(코카스패니얼, 시추).
    # 노란 기운은 두고 모자란 붉은 기운만 채운다
    own = np.median(color[color[:, 0] > 45, 2])
    stain = max(float(step(0.2, 0.06, green.mean())), float(step(10, 7, own))) * (1 - warm)
    log.debug("풀빛 털 %.2f, 밝은 털의 노란 기운 %.0f, 얼룩 %.2f", green.mean(), own, stain)
    # 온몸이 노르스름한 강아지에서 그만큼 노란 털은 얼룩이 아니라 환하게 찍힌 제 털이다. 색을 빼면 흰 얼룩이 된다(비즐라)
    stain = stain * (1 - step(0.55, 0.80, color[:, 2] / max(own, 1)) * step(14, 22, own))
    color[:, 2] *= 1 - 0.6 * green * stain
    color[:, 1] += (0.15 * color[:, 2] - color[:, 1]) * green
    # 짙은 금빛 털은 더 붉다. 형광등 밑에서 찍혀 붉은 기운이 모자라면 올리브색으로 보인다(골든 리트리버)
    gold = step(17, 23, color[:, 2]) * step(30, 50, color[:, 0])
    color[:, 1] += (
        np.maximum(0.25 * color[:, 2] - color[:, 1], 0)
        * gold
        * step(0.0, 0.5, np.float32(own / 20))
    )
    color[:, 0] += 5 * green * stain
    return unlab(color).astype(full.dtype)


def one_hue(full, solid, short, chest=0.0):
    """한 가지 색 강아지의 털은 밝기만 다르고 색기는 같다. 사진의 그늘에 비친 하늘빛이 자줏빛이나 회색 얼룩으로 남은 것을
    온몸의 색기로 맞춘다. 밝은 털은 옅은 가슴 털일 수 있으니 둔다.
    solid: 흰색이 아닌 한 가지 색 강아지인 정도, short: 흰 털이 없는 짧은 털인 정도. 매끈한 털의 옅은 곳은 번쩍인 자리다
    chest: 털마다 금빛 강아지의 목과 가슴인 정도. 턱 밑은 빛이 안 들고 바닥이나 이불의 빛이 비쳐 회색이나 풀빛으로 찍힌다"""
    if solid < 0.05:
        return full
    color = lab(full)
    light = np.maximum(color[:, 0], 0) + 10
    usual = np.median(color[:, 1:] / light[:, None], 0) * light[:, None]
    now, goal = (np.hypot(*c.T) for c in (color[:, 1:], usual))
    log.debug("한 가지 색 정도 %.2f 짧은 털 %.2f 색기 %.3f", solid, short, np.median(goal / light))
    # 색기의 방향은 온몸을 따르고, 세기는 모자란 만큼의 절반을 채운다
    tint = now + (0.5 + 0.3 * chest) * np.maximum(goal - now, 0)
    over = np.float32(color[:, 0] - np.median(color[:, 0]))
    rich = float(
        step(0.22, 0.30, np.float32(np.median(goal / light)))
    )  # 크림색 강아지의 옅은 가슴은 그대로 둔다
    much = solid * np.maximum(np.maximum(0.8 * step(6, -4, over), 0.9 * short), 0.9 * rich * chest)
    color[:, 0] -= 0.8 * solid * short * np.maximum(over - 6, 0)
    color[:, 1:] += much[:, None] * (
        usual * (tint / np.maximum(goal, 1e-3))[:, None] - color[:, 1:]
    )
    return same_hue(color).astype(full.dtype)


def even_face(full, zone, lips, solid):
    """금빛 한 가지 색 강아지(골든 리트리버)의 얼굴에 진 그늘과 햇빛 자국을 고르게 한다. 주둥이 옆의 그늘이 검은 얼룩으로,
    콧등의 햇빛이 흰 줄로 남는다. lips: 입술에 가까워 검은 것이 맞는 정도"""
    color = lab(full)
    usual = middle(color, np.ones(len(color)))
    much = solid * float(step(0.22, 0.30, np.float32(np.hypot(*usual[1:]) / (usual[0] + 10))))
    if much < 0.05:
        return full
    log.debug("금빛 강아지 %.2f 털 %s", much, usual.round(1))
    # 형광등 밑에서 찍힌 금빛 털은 붉은 기운이 모자라 올리브색이 된다
    color[:, 1] += much * max(0.27 * usual[2] - usual[1], 0)
    color[:, 1:] *= 1 + much * 0.18 * float(step(36, 28, np.float32(np.hypot(*usual[1:]))))
    for name in ("정수리", "볼", "주둥이", "귀", "목·가슴"):
        w = zone[:, ZONES.index(name)]
        if w.sum() < 50:
            continue
        now = middle(color, w)
        off = np.float32(color[:, 0] - now[0])
        faint = np.float32(np.hypot(color[:, 1], color[:, 2]) / max(np.hypot(*now[1:]), 1))
        if name == "목·가슴":  # 목과 가슴의 결은 남기고 아주 검은 자국만 걷는다
            off = np.minimum(off + 6, 0)
        k = (
            w
            * (1 - lips)
            * np.maximum(
                0.8 * step(-7, -17, off), 0.85 * step(4, 10, off) * step(0.80, 0.55, faint)
            )
        )
        color += (much * k)[:, None] * (now - color)
    # 골든 리트리버의 귀는 얼굴보다 짙고 붉다. 같은 색이면 귀와 볼이 한 덩어리로 보인다
    ear, face = (zone[:, ZONES.index(n)] for n in ("귀", "정수리"))
    if min(ear.sum(), face.sum()) > 50:
        over = max(middle(color, ear)[0] - middle(color, face)[0] + 9, 0)
        color[:, 0] -= much * ear * over
        color[:, 1] += much * ear * 0.12 * over
    # 그늘에서 찍힌 등은 안장을 두른 듯 검게 남는다
    head = middle(color, zone[:, :HEAD].sum(1))
    for name in ("등", "옆구리", "꼬리"):
        w = zone[:, ZONES.index(name)]
        if w.sum() > 50:
            color[:, 0] += much * w * 0.7 * max(head[0] - 14 - middle(color, w)[0], 0)
    return same_hue(color).astype(full.dtype)


def lone_nape(full, root, zone, much):
    """뒤통수와 뒷덜미는 앞과 옆에서 찍은 사진에 잘 안 보여, 귀 뒤의 그늘이나 배경의 색이 검은 얼룩으로 남는다. 한 가지 색 강아지인데
    정수리와 목보다 훨씬 어두우면 그 둘레의 색으로 바꾼다. much: 그런 강아지인 정도"""
    if much < 0.05:
        return full
    top, neck = (zone[:, ZONES.index(n)] for n in ("정수리", "목·가슴"))
    back = (top + neck) * step(-0.185, -0.170, root[:, 1]) * step(0.290, 0.305, root[:, 2])
    back = back * step(-0.075, -0.095, root[:, 1])
    front = top * (root[:, 1] < -0.185)
    if min(front.sum(), neck.sum()) < 50:
        return full
    color = lab(full)
    around = (middle(color, front) + middle(color, neck)) / 2
    short = np.float32(around[0] - color[:, 0])
    # 앞머리와 볼에도 그만큼 어두운 털이 있으면 무늬다
    rest = np.maximum(front, zone[:, ZONES.index("볼")])
    lone = float(step(0.10, 0.04, np.float32((rest * (short > 18)).sum() / max(rest.sum(), 1))))
    k = much * lone * back * step(7, 16, short)
    log.debug("뒤통수의 검은 얼룩 %.3f", float(k.mean()))
    return unlab(color + k[:, None] * (around - color)).astype(full.dtype)


def lone_throat(full, zone, much):
    """벌린 입의 검은색이 턱 밑의 목털에 찍혀 수염 같은 검은 자국이 남는다. 한 가지 색 강아지의 목에서 한 줌만 훨씬 어두우면 목의 색으로 바꾼다.
    정수리와 볼에도 그만큼 어두운 털이 있으면 무늬다. much: 그런 강아지인 정도"""
    neck = zone[:, ZONES.index("목·가슴")]
    face = zone[:, ZONES.index("정수리")] + zone[:, ZONES.index("볼")]
    if much < 0.05 or min(neck.sum(), face.sum()) < 50:
        return full
    color = lab(full)
    usual = middle(color, neck)
    short = np.float32(usual[0] - color[:, 0])
    some = lambda w: np.float32((w * (short > 20)).sum() / w.sum())
    lone = float(step(0.14, 0.08, some(neck)) * step(0.10, 0.04, some(face)))
    k = much * lone * neck * step(9, 18, short)
    log.debug("턱 밑의 검은 자국 %.3f", float(k.mean()))
    return unlab(color + k[:, None] * (usual - color)).astype(full.dtype)


def patch_kind(color):
    """몸 색(Lab)마다 (흰 강아지의 무늬인 정도, 흰 털인 정도). 색기 없이 조금 어두운 것은 흰 털의 그늘이라 둘 다 아니다"""
    light, tint = np.float32(color[:, 0]), np.float32(np.hypot(color[:, 1], color[:, 2]))
    pale = tint < 16
    snow = np.percentile(light[pale], 75) if pale.sum() > 7 else 0
    if snow < 58:  # 흰 털이 없는 강아지
        return np.zeros(len(color)), np.zeros(len(color))
    patch = np.maximum(step(13, 20, tint) * step(snow - 4, snow - 12, light), step(42, 32, light))
    return patch, step(16, 11, tint) * step(snow - 22, snow - 12, light)


def lost_patches(full, light, shine, root, zone, spots, like, color, photo_zone, hidden, much):
    """흰 강아지의 등과 옆구리에서 사라진 무늬. 사진의 칸을 여럿 섞어 몸 색을 정하다 보니, 넓이가 작은 무늬는 둘레의 흰 털에
    묻혀 없어진다(흰 불독의 갈색 무늬, 폭스테리어의 안장 무늬). 무늬일 것 같은 자리부터 사진에서 본 넓이만큼 되살린다.
    spots: 견준 3D 칸의 자리, like: 그 칸(줄)과 사진의 칸(열)이 닮은 정도, color: 사진의 칸 색(Lab),
    hidden: 얼굴에 가린 칸, much: 무늬가 있는 강아지인 정도(0~1)"""
    trunk = [ZONES.index("등"), ZONES.index("옆구리")]
    body, seen = zone[:, trunk].sum(1), photo_zone[:, trunk].sum(1) * (1 - hidden)
    who = np.flatnonzero(body > 0.05)
    if seen.sum() < 25 or len(who) < 500:
        return full
    patch, white = patch_kind(color)
    share = float((patch * seen).sum() / seen.sum())
    snowy = float((white * seen).sum() / seen.sum())
    made = lab(on_screen(full[who] * light[who] + shine[who, None] * KEY))
    now, _ = patch_kind(made)
    left = float((now * body[who]).sum() / body[who].sum())
    much = much * float(step(0.05, 0.09, np.float32(share)) * step(0.22, 0.32, np.float32(snowy)))
    much *= float(step(0.95, 0.75, np.float32(left / max(share, 1e-3))))
    log.debug("사라진 무늬 사진 %.2f 흰 털 %.2f 3D %.2f 되살림 %.2f", share, snowy, left, much)
    if much < 0.05:
        return full
    top = np.argpartition(-like, 10, 1)[:, :10]
    score = np.take_along_axis(like, top, 1)
    score = np.exp((score - score.max(1, keepdims=True)) / 0.018)
    maybe = (score * patch[top]).sum(1) / score.sum(1)
    tone = score * patch[top] + 1e-6 * seen[top] * patch[top] + 1e-12
    tone = (color[top] * tone[..., None]).sum(1) / tone.sum(1)[:, None]
    far, near = cKDTree(spots).query(root[who], k=24, workers=CORES)
    fade = np.exp(-((far / 0.022) ** 2)) + 1e-9
    value = (fade * maybe[near]).sum(1) / fade.sum(1)
    fade = fade * (maybe[near] + 1e-4)
    goal = (tone[near] * fade[..., None]).sum(1) / fade.sum(1)[:, None]
    order = np.argsort(-value)
    edge = value[order][np.searchsorted(np.cumsum(body[who][order]) / body[who].sum(), share)]
    edge = max(edge, 0.12)
    add = step(edge - 0.04, edge + 0.03, np.float32(value)) * (1 - now) * much * body[who]
    goal[:, 0] += 0.35 * (made[:, 0] - np.median(made[:, 0])).clip(-15, 15)  # 털마다의 결
    fixed = hair_color(unlab(goal), light[who], shine[who, None] * KEY)
    out = full.copy()
    out[who] = np.exp(
        np.log(full[who] + 2e-3) * (1 - add[:, None]) + np.log(fixed + 2e-3) * add[:, None]
    )
    return np.clip(out, 0.003, 1).astype(full.dtype)


def white_chest(full, at, normal, neck, chin, views):
    """짙은 강아지의 흰 가슴. 사진의 칸은 생김새가 닮은 자리에 칠해져서, 턱 밑부터 난 흰 털이 앞다리 사이로 내려가고
    그마저 위에서 내려온 짙은 털에 덮인다. 정면 사진에서 턱부터 가슴 끝까지 몇 번째 높이에 있었는지로 다시 놓는다.
    at: 털의 끝 쪽(보이는 자리), chin: 3D 턱의 높이, views: 정면 사진마다 가슴 칸의 (자리, Lab 색, 턱의 자리)"""
    front = neck * step(-0.10, -0.40, normal[:, 1]) * (at[:, 2] < chin)
    on = front > 0.3
    if on.sum() < 200:
        return full
    color = lab(full)
    rich = float(((color[on, 0] < 60) | (np.hypot(*color[on, 1:].T) > 20)).mean())
    low, wide = np.percentile(at[on, 2], 3), np.percentile(np.abs(at[on, 0]), 95)
    tall3, side3 = (chin - at[on, 2]) / (chin - low), np.abs(at[on, 0]) / wide
    much, whites = np.zeros(on.sum(), np.float32), []
    for spot, seen, (cx, cy) in views:
        under = spot[:, 1] > cy
        if rich < 0.3 or under.sum() < 15:
            continue
        spot, seen = spot[under], seen[under]
        tint = np.hypot(seen[:, 1], seen[:, 2])
        white = step(46, 62, seen[:, 0]) * step(22, 14, tint)
        # 흰 곳과 짙은 곳이 다 있고 또렷이 달라야 무늬다
        rest = white < 0.3
        if white.mean() < 0.06 or rest.mean() < 0.15:
            continue
        snow = np.average(np.c_[seen[:, 0], tint], axis=0, weights=white**2)
        fur = np.median(np.c_[seen[:, 0], tint][rest], 0)
        if snow[0] - fur[0] < 20 and fur[1] - snow[1] < 14:
            continue
        tall = (spot[:, 1] - cy) / (np.percentile(spot[:, 1], 97) - cy)
        side = np.abs(spot[:, 0] - (cx + np.median(spot[:, 0])) / 2)
        side = side / np.percentile(side, 95)
        gap = ((tall3[:, None] - tall) / 0.09) ** 2 + ((side3[:, None] - side) / 0.20) ** 2
        near = np.exp(-gap / 2)
        much = np.maximum(much, near @ white / (near.sum(1) + 1e-3))
        whites.append(np.average(seen, axis=0, weights=white * step(60, 74, seen[:, 0]) + 1e-6))
    if not whites:
        return full
    goal = np.mean(whites, 0)
    goal[0] = max(goal[0], 95)  # 가슴 아래쪽은 화면에서 그늘이 진다
    color[on] += (goal - color[on]) * (step(0.25, 0.45, much) * front[on])[:, None]
    return unlab(color).astype(full.dtype)


def chin(full, jaw, lip, chest, blurry=0.0):
    """주둥이는 어두운데 턱만 가슴처럼 밝으면, 작게 찍힌 얼굴의 턱 자리에 가슴 털이 찍힌 것이다. 윗입술 색으로 칠한다.
    blurry: 얼굴이 작게 찍혀 턱을 가를 수 없는 정도. 그럴수록 가슴과 조금 다른 색이어도 가슴 털로 본다"""
    if min(jaw.sum(), lip.sum(), chest.sum()) < 30:
        return full
    j, u, c = (np.median(lab(full[m]), 0) for m in (jaw, lip, chest))
    near = np.linalg.norm(j - c) - 20 * blurry
    much = step(18, 28, j[0] - u[0]) * step(22, 14, near)
    out = full.copy()
    now = lab(full[jaw])
    out[jaw] = unlab(now + (u + 0.3 * (now - j) - now) * much)
    return out


def tan_marks(color, face, photo, weight):
    """검은 몸에 황갈색 무늬가 있는 강아지(로트와일러, 도베르만)의 얼굴. 얼굴이 작게 찍히면 검은 털과 황갈색 털이 섞여
    무늬가 분홍빛 회색이 된다. 밝기는 그대로 두고, 그 밝기만큼 황갈색이 섞였다고 보고 색기를 되돌린다.
    color: 털의 색(Lab), face: 얼굴의 털인 정도, photo: 사진 칸의 색, weight: 칸의 무게"""
    center = coats(photo, weight)
    tint = np.hypot(center[:, 1], center[:, 2])
    black = (center[:, 0] < 28) & (tint < 12)
    tan = (tint > 20) & (center[:, 0] > 35) & (center[:, 0] < 74) & (center[:, 2] > center[:, 1])
    pale = (weight * (photo[:, 0] > 76) * (np.hypot(photo[:, 1], photo[:, 2]) < 14)).sum()
    if not black.any() or not tan.any() or pale > 0.06 * weight.sum():
        return color
    dark, warm = center[black].mean(0), center[tan].mean(0)
    mixed = np.clip((color[:, 0] - dark[0] - 4) / (warm[0] - dark[0]), 0, 1) ** 0.8
    now = np.hypot(color[:, 1], color[:, 2])
    goal = mixed[:, None] * warm[1:]
    k = face * step(3, 8, np.float32(now)) * step(0.15, 0.35, np.float32(mixed))
    k = k * step(-1, 2, np.float32(color[:, 1])) * (np.linalg.norm(goal, axis=1) > now)
    out = color.copy()
    out[:, 1:] += (goal - out[:, 1:]) * k[:, None]
    return out


def bright_tan(full, light, shine, color, weight, photo, much):
    """검은 몸에 황갈색 무늬가 있는 강아지는 거의 다 검어서, 어두운 방에서 찍힌 사진인지 온몸의 색으로는 모른다. 그대로 칠하면
    같은 강아지도 사진에 따라 무늬가 황갈색이 되거나 안 보일 만큼 짙은 갈색이 된다. 무늬가 환하게 찍힌 사진이 있으면 그만큼 밝힌다.
    color: 사진 칸의 색(Lab), weight: 칸의 무게, photo: 칸이 어느 사진인지, much: 검은 바탕에 흰 털이 없는 강아지인 정도"""

    def tan(c):
        tint = np.hypot(c[:, 1], c[:, 2])
        return step(9, 15, tint) * step(1, 4, c[:, 1]) * step(0.7, 1.0, c[:, 2] / (c[:, 1] + 0.1))

    here = weight * tan(color) * (color[:, 0] > 15)
    names = [k for k in np.unique(photo) if here[photo == k].sum() >= 4]
    if much < 0.01 or len(names) < 2:
        return full
    top = max(middle(color[photo == k], here[photo == k])[0] for k in names)
    shine = shine[:, None] * KEY
    shown = lab(on_screen(full * light + shine))
    mine = tan(shown)
    if mine.sum() < 50:
        return full
    now = middle(shown, mine)[0]
    lift = much * np.clip(min(top, 46) - 2 - now, 0, 15)
    log.debug("황갈색 무늬 밝기 %.0f, 환한 사진 %.0f → +%.1f", now, top, lift)
    if lift < 0.5:
        return full
    goal = shown * ((now + 16 + lift) / (now + 16)) + [16 * lift / (now + 16), 0, 0]
    return full + (hair_color(unlab(goal), light, shine) - full) * mine[:, None]


NO_MARKS = (0.0, 0.0, 0.0, None)


def tan_points(color, zone, photo):
    """검은 몸에 황갈색 점 무늬(로트와일러, 도베르만, 미니핀, 검은 닥스훈트와 치와와)가 있는 강아지인지를 사진 칸의 색으로 본다
    → (그 무늬인 정도, 무늬가 가슴에서도 보인 정도, 주둥이 옆에서 뚜렷이 보인 정도, 얼굴과 다리에 있는 황갈색의 Lab).
    주둥이와 발이 황갈색이고 등과 정수리는 검어야 한다. 부위는 사진마다 따로 보고, 가장 뚜렷한 사진을 믿는다.
    color: 칸의 색(Lab), zone: 칸마다 ZONES의 비중, photo: 칸이 어느 사진인지"""
    tint = np.hypot(color[:, 1], color[:, 2])
    tan = step(9, 15, tint) * step(1, 4, color[:, 1]) * step(80, 72, color[:, 0])
    tan *= step(0.5, 0.8, color[:, 2] / (color[:, 1] + 0.1)) * step(12, 20, color[:, 0])
    pale = step(60, 70, color[:, 0]) * step(22, 14, tint)
    part = lambda name: zone[:, ZONES.index(name)]

    def most(mark, name, least):
        w = [part(name) * (photo == k) for k in np.unique(photo)]
        return max((float((mark * v).sum() / v.sum()) for v in w if v.sum() > least), default=0.0)

    black = part("등") + part("옆구리") + part("정수리")
    low = tan * (part("주둥이") + part("볼") + part("다리") + part("발"))
    if black.sum() < 20 or low.sum() < 4:
        return NO_MARKS
    much = step(0.06, 0.14, most(tan, "주둥이", 10))
    much *= max(step(0.2, 0.5, most(tan, "발", 4)), step(0.06, 0.14, most(tan, "다리", 20)))
    much *= step(36, 28, middle(color, black)[0]) * step(0.20, 0.08, most(pale, "목·가슴", 15))
    return (
        float(much),
        float(much * step(0.015, 0.04, most(tan, "목·가슴", 20))),
        float(much * step(0.12, 0.25, most(tan, "주둥이", 10))),
        middle(color, low * (step(10, 40, color[:, 0]) * step(10, 24, tint) + 1e-3)),
    )


CHEST_DOT = (0.025, 0.200)  # 가슴 점의 가운데: 몸 가운데에서 옆으로, 바닥에서 위로(m)
CHEST_DOT_SIZE = (0.014, 0.021)  # 가슴 점의 반지름: 가로, 세로(m)
TAN_TINT = 24  # 황갈색 점의 색기(Lab의 a와 b를 합한 크기)는 바랜 사진에서도 이만큼은 된다


def black_and_tan(full, light, shine, at, normal, zone, nose, marks):
    """검은 몸에 황갈색 점 무늬가 있는 짧은 털 강아지. 털이 적은 배의 회색 살이 등과 옆구리로 번져 몸이 회갈색이 되고,
    가슴 양쪽의 황갈색 점은 위에서 내려온 검은 털에 덮인다. 몸의 검은 털을 머리만큼 검게 하고, 가슴의 점을 다시 놓는다.
    주둥이의 콧등은 검고 옆은 황갈색이다. at: 털의 끝 쪽(보이는 자리), nose: 코끝, marks: tan_points의 답"""
    much, chest, muzzle, warm = marks
    part = lambda *names: zone[:, [ZONES.index(n) for n in names]].sum(1)
    if much < 0.05:
        return full
    shine = shine[:, None] * KEY
    shown = lab(on_screen(full * light + shine))
    tint = np.hypot(shown[:, 1], shown[:, 2])
    dark = (shown[:, 0] < 40) & (tint < 12)
    head = (part("정수리", "귀") > 0.5) & dark
    if head.sum() < 200:
        return full
    usual = np.median(shown[head], 0)
    goal = shown.copy()
    body = much * part("목·가슴", "등", "옆구리", "다리", "꼬리") * step(15, 10, tint)
    goal[:, 0] -= 0.85 * body * np.maximum(shown[:, 0] - usual[0] - 3, 0)
    limbs = (part("주둥이", "볼", "다리", "발") > 0.5) & (shown[:, 0] > 26) & (shown[:, 2] > 11)
    if limbs.sum() > 200:
        warm = np.median(shown[limbs], 0)
    warm = np.r_[np.clip(warm[0], 36, 56), warm[1:]]
    warm[1:] *= np.clip(TAN_TINT / max(np.hypot(*warm[1:]), 1e-3), 1, 2)
    # 흰 털도 회색 털도 없는 강아지라, 주둥이와 눈썹과 다리의 밝은 털은 색이 바랬어도 황갈색이다
    mixed = np.clip((shown[:, 0] - usual[0]) / (warm[0] - usual[0]), 0, 1)
    marked = part("주둥이", "볼", "다리", "발") * step(20, 30, shown[:, 0])
    marked = much * np.maximum(marked, part("정수리") * step(34, 44, shown[:, 0]))
    short = np.clip(1 - tint / np.maximum(mixed * np.hypot(*warm[1:]), 1e-3), 0, 1)
    goal[:, 1:] += (mixed[:, None] * warm[1:] - goal[:, 1:]) * (marked * step(0, 0.3, short))[
        :, None
    ]
    far = np.hypot(*((np.abs(at[:, [0, 2]]) - CHEST_DOT) / CHEST_DOT_SIZE).T)
    dot = (
        chest * step(1.45, 0.55, far) * step(-0.2, -0.5, normal[:, 1]) * (1 - zone[:, :HEAD].sum(1))
    )
    cheek = part("주둥이") * step(0.35, 0.65, np.abs(normal[:, 0]))
    cheek = 0.85 * muzzle * cheek * step(nose[2] + 0.010, nose[2] + 0.002, at[:, 2])
    dot = np.maximum(dot, cheek)
    new = warm + [1, 0.3, 0.3] * (shown - usual).clip(-6, 6)
    goal += np.where(new[:, :1] > goal[:, :1], new - goal, 0) * dot[:, None]
    log.debug("검정과 황갈색 %.2f 가슴 %.2f %s 머리 %s", much, chest, warm.round(), usual.round())
    k = np.linalg.norm(goal - shown, axis=1) > 0.5
    return np.where(k[:, None], hair_color(unlab(goal), light, shine), full).astype(full.dtype)


def dots(dogs, wide, deep):
    """사진 속 흰 털에 짙은 점이 얼마나 촘촘히 흩어져 있는지 → 흰 털 1000칸에 있는 점의 개수. 흰 털이 없으면 0.
    점은 가로, 세로, 두 대각선 어느 쪽으로 봐도 가까이에 흰 털이 있는 짙은 자리다. 큰 무늬의 안쪽과 길게 이어진 그늘은
    한쪽이라도 흰 털이 멀어서 안 센다.
    dogs: 사진마다 찾은 강아지, wide: 점보다 넓은 폭(칸. 강아지 넓이를 160칸×160칸으로 본다), deep: 둘레보다 어두운 비율"""
    slope = np.eye(round(wide * 0.71), dtype=bool)
    ways = np.ones((1, wide), bool), np.ones((wide, 1), bool), slope, slope[:, ::-1]
    found = ground = 0
    for dog in dogs.values():
        (y, x), k = np.nonzero(dog.mask), 160 / max(dog.mask.sum(), 1) ** 0.5
        if len(y) < 400:
            continue
        box = (int(x.min()), int(y.min()), int(x.max()) + 1, int(y.max()) + 1)
        size = tuple(max(1, round((b - a) * k)) for a, b in (box[::2], box[1::2]))
        how = Image.Resampling.BOX if k < 1 else Image.Resampling.BILINEAR
        small = np.asarray(dog.image.resize(size, how, box=box)) / 255
        inside = np.asarray(Image.fromarray(dog.mask).convert("L").resize(size, how, box=box))
        color = lab(np.where(small <= 0.04045, small / 12.92, ((small + 0.055) / 1.055) ** 2.4))
        inside = nd.binary_erosion(inside > 127, iterations=3)
        if not inside.any():
            continue
        # 윤곽 밖은 검다고 보아, 가장자리의 그늘을 점으로 세지 않는다
        light = np.pad(np.where(inside, color[..., 0], 0), wide)
        near = np.min([nd.grey_closing(light, footprint=way) for way in ways], 0)
        near = near[wide:-wide, wide:-wide]
        top = np.percentile(color[inside, 0], 90)
        pale = inside & (near > 0.75 * top)
        a, b = np.median(color[inside & (color[..., 0] > 0.75 * top), 1:], 0)
        # 가장 밝은 털도 검거나 황갈색이거나, 흰 털이 조금뿐이다
        if top < 40 or b > 0 and np.hypot(a, b) > 22 or pale.sum() < 0.15 * inside.sum():
            continue
        dark = np.where(pale, 1 - color[..., 0] / np.maximum(near, 1), 0)
        spots = (dark > deep) & (dark == nd.maximum_filter(dark, 5))
        found += nd.label(spots, np.ones((3, 3)))[1]
        ground += pale.sum()
    return 1000 * found / max(ground, 1)


def photo_dots(image, px, mm):
    """사진의 얼굴에서 잔점인 정도(0~1)를 자리(px)마다 잰다. 점은 둘레 9mm의 밝은 털보다 훨씬 어두운 작은 자리다.
    mm: 얼굴의 1mm가 몇 픽셀인지"""
    wide = max(3, round(9 * mm)) | 1
    lo = np.maximum(np.floor(px.min(0)).astype(int) - wide, 0)
    hi = np.ceil(px.max(0)).astype(int) + wide
    part = np.asarray(image.convert("RGB"), np.float32)[lo[1] : hi[1], lo[0] : hi[0]] / 255
    light = lab(np.where(part <= 0.04045, part / 12.92, ((part + 0.055) / 1.055) ** 2.4))[..., 0]
    y, x = np.mgrid[:wide, :wide] - wide // 2
    near = nd.grey_closing(light, footprint=x * x + y * y <= (wide / 2) ** 2)
    dark = 1 - light / np.maximum(near, 1)
    at = (px - lo)[:, ::-1].T
    dark, near = (nd.map_coordinates(v, at, order=1, mode="nearest") for v in (dark, near))
    return step(0.10, 0.26, np.float32(dark)) * step(38, 50, np.float32(near))


def flecks(full, at, zone, much, long=0.0, seen=(0, 0)):
    """흰 바탕에 짙은 잔점이 촘촘한 품종(저먼 숏헤어드 포인터, 잉글리시 세터). 점이 사진을 읽는 한 칸보다 훨씬 작아
    바탕이 그냥 희거나 흐린 회색이 된다. 밝은 털에만 귀와 같은 짙은 색의 잔점을 찍는다.
    at: 털이 겉으로 보이는 자리. 뿌리로 재면 점 하나가 털 길이만큼 길게 늘어난다,
    long: 털이 긴 정도(0~1). 긴 털은 점을 옆으로 늘여서 덜 찍는다, seen: 얼굴 털마다 (사진에서 점이 보인 정도, 그 자리가 사진에 잘 보인 정도)"""
    hair = lab(full)
    ear = zone[:, ZONES.index("귀")] > 0.5
    if much < 0.05 or ear.sum() < 50:
        return full
    # 점은 그 강아지의 가장 짙은 털과 같은 색이다. 짙은 털이 없으면 귀에서 짙은 쪽 절반의 색
    dark = hair[:, 0] < 32
    ink = np.median(
        full[dark]
        if dark.sum() > 0.02 * len(full)
        else full[ear][hair[ear, 0] <= np.median(hair[ear, 0])],
        0,
    )
    ink = ink * min(1.0, 0.16 / max(float(ink.mean()), 1e-4))
    pale = step(58, 68, hair[:, 0])
    rng = np.random.default_rng(6)
    on = np.flatnonzero((pale > 0.5) & ~ear)
    if len(on) < 500:
        return full
    pick = rng.permutation(on)[: len(on) // (26 + int(20 * long))]
    sizes = rng.uniform(0.0012, 0.0034, len(pick)) * rng.choice([1.0, 1.5], len(pick))
    # 가슴의 긴 털에 잔점을 찍으면 줄무늬가 된다. 덜 찍고, 털 길이에 견줘 둥글어 보이게 크고 흐리게 찍는다
    chest = zone[:, ZONES.index("목·가슴")] * long
    stay = rng.random(len(pick)) > 0.72 * chest[pick]
    centers, sizes = at[pick][stay], (sizes * (1 + 1.3 * chest[pick]))[stay]
    d, i = cKDTree(centers).query(at, k=3, workers=CORES)
    spot = (
        step(0.0008, -0.0008, np.float32((d - sizes[i]).min(1)))
        * pale
        * much
        * (0.85 - 0.25 * long - 0.20 * chest)
        * (1 - seen[1])
    )
    spot = np.maximum(spot, 0.9 * much * seen[0] * seen[1])
    return (full * (1 - spot[:, None]) + ink * spot[:, None]).astype(full.dtype)


def black_muzzle(full, near, skull, much, always=0.0, half=None):
    """주둥이가 검은 품종(말리노이즈, 그리펀)인데 사진에 한쪽만 보였거나 번쩍인 빛에 옅게 찍혀 주둥이가 얼룩덜룩하면,
    검은 쪽 색으로 고르게 한다. 흰 주둥이는 그대로 둔다. near: 털마다 코에 가까운 정도(0~1),
    always: 주둥이가 늘 검은 품종인 정도(0~1). 조금만 검게 보였어도 검은 주둥이로 본다,
    half: 왼쪽과 오른쪽을 겹친 털의 자리"""
    core = near > 0.6
    if much < 0.05 or core.sum() < 100 or skull.sum() < 50:
        return full
    color, brow = lab(full), np.median(lab(full[skull]), 0)
    tint = np.hypot(color[:, 1], color[:, 2])
    snowy, grey = (core & (tint < 12) & on for on in (color[:, 0] > 72, color[:, 0] < 64))
    if always < 0.5 and min(snowy.sum(), grey.sum()) > 0.15 * core.sum():
        # 검은 주둥이에 흰 무늬가 섞인 복서. 얼굴이 작게 찍히면 흰 털과 검은 털이 섞여 회색이 된다. 가까운 쪽으로 가른다
        light = color[:, 0].copy()
        if half is not None:  # 두 쪽을 함께 봐야 한쪽에만 얼룩이 생기지 않는다
            on = near > 0
            light[on] = light[on][cKDTree(half[on]).query(half[on], k=40)[1]].mean(1)
        bright = step(52, 74, light)[:, None]
        ink = np.float32([min(np.percentile(color[grey, 0], 10), 20), 1, 1])
        goal = ink * (1 - bright) + np.median(color[snowy], 0) * bright
        color += (goal - color) * (0.9 * much * near * step(14, 9, tint))[:, None]
        return unlab(color).astype(full.dtype)
    dark = color[core, 0] < min(brow[0] - 14, 42)
    if dark.sum() < 50:
        return full
    ink = np.median(color[core][dark], 0)
    least = 0.20 - 0.16 * always
    # 셋에 하나쯤은 이미 검어야 한다. 흰 털이 섞인 주둥이(복서, 보스턴테리어)는 무늬다
    white = (color[core, 0] > 66) & (np.hypot(*color[core, 1:].T) < 14)
    k = (
        much
        * step(least, 1.7 * least, np.float32(dark.mean()))
        * max(float(step(0.20, 0.08, np.float32(white.mean()))), always)
    )
    k = float(k) * near * step(2, 12, color[:, 0] - ink[0])
    log.debug(
        "검은 주둥이 %s, 이미 검은 비율 %.2f, 고친 털 %.2f", ink.round(), dark.mean(), k.mean()
    )
    return unlab(color + (ink + 0.25 * (color - ink) - color) * (0.85 * k)[:, None])


def dalmatian(full, root, zone, much):
    """달마시안의 점. 온몸 사진에서 점 하나는 사진을 읽는 한 칸보다 작아서, 흰 털과 섞여 회색 얼룩 하나가 된다.
    몸은 희게 하고 점을 흩어 찍는다. 얼굴은 사진의 점이 또렷하면 그대로 둔다. much: 달마시안인 정도(0~1)"""
    if much < 0.05:
        return full
    ear = zone[:, ZONES.index("귀")]
    face = zone[:, :HEAD].sum(1) - ear
    body = zone[:, HEAD:].sum(1)
    hair = lab(full)
    muddy = (hair[:, 0] < 62)[zone[:, ZONES.index("주둥이")] > 0.5]
    muddy = float(step(0.25, 0.45, np.float32(muddy.mean() if len(muddy) else 0)))
    here = (body + face * muddy) * much
    light, dark = hair[:, 0] > 70, hair[:, 0] < 40
    white = np.median(full[light & (body > 0.5)], 0) if (light & (body > 0.5)).sum() > 99 else 0.8
    white = np.maximum(white, 0.62)
    white = white * (1 - 0.6) + white.mean() * 0.6  # 흰 털에 비친 풀과 흙의 색을 덜어 낸다
    # 점이 간 색(리버)인 달마시안도 있다. 귀나 가장 짙은 털에 붉은 기운이 뚜렷할 때만 갈색으로 찍는다
    deep = np.median(full[dark], 0) if dark.sum() > 99 else np.array([0.02, 0.02, 0.02])
    brown = float(step(9, 14, np.float32(np.hypot(*lab(deep[None])[0, 1:]))))
    ink = np.array([0.018, 0.017, 0.017]) * (1 - brown) + np.array([0.085, 0.036, 0.020]) * brown
    rng = np.random.default_rng(5)
    small = zone[:, [ZONES.index(z) for z in ("다리", "발", "꼬리")]].sum(1) + face
    centers, sizes = [], []
    for i in rng.permutation(len(root))[:6000]:
        size = rng.uniform(0.0045, 0.0112) * (1 - 0.35 * small[i])
        gap = 0.0165 * (1 - 0.25 * small[i])
        if centers:
            far = np.linalg.norm(np.array(centers) - root[i], axis=1)
            if (far < gap + size + np.array(sizes)).any():
                continue
        centers.append(root[i])
        sizes.append(size)
    centers, sizes = np.array(centers), np.array(sizes)
    d, i = cKDTree(centers).query(root, k=min(3, len(centers)), workers=CORES)
    turn = root - centers[i[:, 0]]
    wave = 0.0010 * np.sin(
        np.arctan2(turn[:, 2], turn[:, 1]) * 3 + 7.0 * i[:, 0]
    )  # 완전히 둥글지 않다
    spot = step(0.0012, -0.0012, np.float32((d - sizes[i]).min(1) + wave))[:, None]
    each = np.clip(full.mean(1) / np.maximum(np.median(full.mean(1)), 1e-4), 0.93, 1.05)[:, None]
    coat = white * each * (1 - spot) + ink * spot
    out = full * (1 - here[:, None]) + coat * here[:, None]
    # 흐려져 회색이 된 짙은 귀는 점과 같은 색으로
    grey = (much * ear * step(78, 68, np.float32(np.median(hair[ear > 0.5, 0]))))[:, None]
    out = out * (1 - grey) + ink * grey
    return np.clip(out, 0.002, 1).astype(full.dtype)


BROW = (-0.004, 0.0165)  # 눈썹 점의 가운데: 눈에서 안쪽으로, 위로(m)
BROW_SIZE = (0.0080, 0.0060)  # 눈썹 점의 반지름: 가로, 세로(m)


def brow_dots(full, shown, eye, skull, face, legs, photos, sure=0.0):
    """네눈박이. 이마가 검고 주둥이나 볼, 다리가 황갈색인 강아지(로트와일러, 도베르만, 검은 시바견, 버니즈)는 두 눈 위에도
    황갈색 점이 있다. 점이 작아 사진에서 흐려지고, 심은 뒤에는 앞쪽의 검은 털이 덮어 안 보인다. 얼굴의 황갈색으로 다시 칠한다.
    shown: 털 한가운데의 자리(겉에 보이는 자리), skull: 이마의 털, face: 주둥이와 볼의 털, legs: 다리의 털,
    photos: 사진마다 (털마다 사진에서 본 색, 그 자리가 잘 보이는 정도, ...), sure: 사진 칸에서 본 황갈색 점 무늬인 정도(tan_points)"""
    if min(skull.sum(), face.sum(), legs.sum()) < 50:
        return full
    low, leg = lab(full[face]), lab(full[legs])
    top = np.median(lab(full[skull]), 0)
    warm = [
        (c[:, 0] > max(32, top[0] + 6)) & (c[:, 0] < 78) & (c[:, 2] > 9) & (c[:, 2] > c[:, 1])
        for c in (low, leg)
    ]
    much = step(44, 38, top[0]) * step(14, 9, np.hypot(top[1], top[2]))
    limbs = step(0.03, 0.07, warm[0].mean()) * step(0.10, 0.25, warm[1].mean())
    much *= max(limbs, sure * (warm[0].sum() > 50))
    out_, up = np.abs(shown[:, 0]) - abs(eye[0]), shown[:, 2] - eye[2]
    front = shown[:, 1] < eye[1] + 0.035
    window = skull & front & (np.abs(out_) < 0.018) & (up > 0.007) & (up < 0.032)
    seen = []
    for color, trust, *_ in photos:  # 또렷한 사진에 점이 없으면 칠하지 않는다
        see = window & (trust > 0.4)
        if see.sum() > 60:
            bright = lab(color[see])[:, 0]
            seen.append(np.percentile(bright, 93) - np.median(bright))
    log.debug(
        "눈썹 점 %.2f: 이마 %s, 황갈색 얼굴 %.2f 다리 %.2f, 사진에서 본 밝기 차이 %s",
        much,
        top.round(),
        warm[0].mean(),
        warm[1].mean(),
        np.round(seen, 1),
    )
    if much < 0.05 or (seen and max(seen) < 3):
        return full
    wide, high = np.multiply(BROW_SIZE, 1 - 0.2 * sure)  # 도베르만과 닥스훈트의 점은 작고 둥글다
    far = np.hypot((out_ - BROW[0]) / wide, (up - BROW[1]) / high)
    k = (much * step(1.25, 0.75, far) * front)[:, None]
    tan = np.median(full[face][warm[0]], 0)
    each = full.mean(1) / max(np.median(full[skull].mean(1)), 1e-4)  # 가닥마다의 밝기 차이는 남긴다
    dot = tan * np.clip(each, 0.8, 1.2)[:, None]
    return np.where(k > 0, full + np.maximum(dot - full, 0) * k, full).astype(full.dtype)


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


# 온몸이 한 색이면 3D의 몸은 정수리보다 이만큼까지만 어둡다(Lab의 L)
BELOW_HEAD = {
    "목·가슴": 4, "등": 2, "옆구리": 5, "배": 10, "다리": 7, "발": 9, "꼬리": 4,
}  # fmt: skip


def body_like_head(full, light, shine, zone, photo_zone, solid):
    """한 가지 색 강아지를 정면에서만 찍으면 몸은 머리 밑의 그늘진 가슴만 보인다. 그 색을 그대로 칠하면 머리만 갈색이고 몸은
    까만 강아지가 된다(푸들). 등이 안 찍혔으면 화면에서 머리보다 훨씬 어두운 몸을 머리 색에 가깝게 밝힌다.
    solid: 한 가지 색인 정도"""
    much = solid * float(step(30, 10, np.float32(photo_zone[:, ZONES.index("등")].sum())))
    top = zone[:, 0]
    if much < 0.05 or top.sum() < 50:
        return full
    shine = shine[:, None] * KEY
    shown = lab(on_screen(full * light + shine))
    head, goal = middle(shown, top), shown.copy()
    for name, below in BELOW_HEAD.items():
        w = zone[:, ZONES.index(name)]
        if w.sum() < 50:
            continue
        now = middle(shown, w)
        short = max(head[0] - below - now[0], 0)
        goal[:, 0] += w * short
        # 가운데 값만 맞추면 사진에서 본 앞가슴만 홀로 어둡게 남는다
        goal[:, 0] += w * 0.6 * np.maximum(head[0] - below - 2 - goal[:, 0], 0)
        # 어두워도 빛깔은 머리와 같아야 한다. 붉은 쪽으로 조금만 치우쳐도 어두운 털은 자줏빛으로 보인다
        tint = head[1:] * (goal[:, :1] / max(head[0], 1)).clip(0, 1.2) * [0.9, 1.1]
        same = float(step(5, -1, np.float32(now[0] - head[0])))  # 가슴이 더 밝으면 다른 색의 털이다
        goal[:, 1:] += (w * same)[:, None] * (tint - goal[:, 1:])
    moved = np.abs(goal - shown).max(1) > 0.3
    log.debug("머리 색을 따른 몸 %.2f: 머리 %s, 옮긴 털 %.2f", much, head.round(), moved.mean())
    out = full.copy()
    mixed = shown[moved] + much * (goal[moved] - shown[moved])
    out[moved] = hair_color(unlab(mixed), light[moved], shine[moved])
    return out.astype(full.dtype)


def faded_body(full, light, shine, zone, much, over=3):
    """햇빛이나 플래시를 받은 등은 사진마다 훨씬 옅게 찍힌다. 한 가지 색인 곱슬 강아지의 몸이 머리보다 over 넘게 밝으면
    그만큼 누르고 빛깔을 머리에 맞춘다(푸들). much: 그런 강아지인 정도"""
    top, body = zone[:, 0], zone[:, HEAD:].sum(1)
    if much < 0.05 or top.sum() < 50 or body.sum() < 50:
        return full
    shine = shine[:, None] * KEY
    shown = lab(on_screen(full * light + shine))
    head, now = middle(shown, top), middle(shown, body)
    far = now[0] - head[0] - over
    if head[0] > 72 or far < 1:  # 옅은 크림색 강아지의 몸은 머리와 밝기가 거의 같다
        return full
    goal = shown.copy()
    goal[:, 0] -= body * far
    goal[:, 1:] += body[:, None] * np.maximum(head[1:] - now[1:], 0) * 0.7
    log.debug("머리보다 옅은 몸: 머리 %s, 몸 %s", head.round(), now.round())
    at = body > 0.05
    out = full.copy()
    out[at] = hair_color(unlab(shown[at] + much * (goal[at] - shown[at])), light[at], shine[at])
    return out.astype(full.dtype)


def plain_face(full, zone, much):
    """한 가지 색 곱슬 강아지(푸들)의 볼과 주둥이에 묻은 햇빛과 그늘을 정수리 색에 가깝게 고르게 한다. 말린 털에 얼룩까지 있으면
    얼굴의 굴곡이 안 보인다. much: 그런 강아지인 정도"""
    top = zone[:, ZONES.index("정수리")]
    if much < 0.05 or top.sum() < 50:
        return full
    color = lab(full)
    head = middle(color, top)
    if np.hypot(*head[1:]) < 12:  # 흰색, 회색, 검은색 강아지의 색기는 믿기 어렵다
        return full
    w = much * zone[:, [ZONES.index("볼"), ZONES.index("주둥이")]].sum(1)
    off = np.float32(color[:, 0] - head[0])
    color[:, 0] -= 0.65 * w * np.sign(off) * np.maximum(np.abs(off) - 5, 0)
    # 머리와 귀는 사진의 결을 남기고 홀로 번쩍인 한 줌만 누른다
    rest = much * (top + zone[:, ZONES.index("귀")])
    color[:, 0] -= 0.7 * rest * np.maximum(off - 13, 0)
    tint = head[1:] * ((color[:, :1] + 10) / (head[0] + 10))
    color[:, 1:] += 0.75 * w[:, None] * (tint - color[:, 1:])
    return same_hue(color).astype(full.dtype)


def curl_shade(full, at, much, size=0.0065):
    """곱슬 가닥 하나하나가 보이게 가닥의 한가운데는 밝고 가닥 사이는 어둡게 한다(푸들). 고르게 칠하면 말린 털도 한 덩어리로 보여
    털이 없는 듯 밋밋하다. at: 가닥을 나누는 털의 자리, much: 털마다의 세기(0~1), size: 가닥 하나의 크기(m)"""
    on = np.flatnonzero(much > 0.02)
    if len(on) < 200:
        return full
    r = np.random.default_rng(5)
    at = at[on]
    # 가닥의 한가운데를 고르게 흩는다: 칸마다 털 하나
    _, first = np.unique(np.floor(at / size).astype(int), axis=0, return_index=True)
    middle_ = at[first] + r.normal(0, 0.15 * size, (len(first), 3)).astype(at.dtype)
    far, who = cKDTree(middle_).query(at, k=2)
    gap = step(0.30, 0.0, np.float32((far[:, 1] - far[:, 0]) / size))  # 두 가닥의 사이
    own = r.normal(0, 0.07, len(first))[who[:, 0]]
    out = full.copy()
    gap = gap * (1 - 0.5 * step(0.30, 0.65, out[on].mean(1)))  # 흰 털 사이는 빛이 번져 덜 어둡다
    out[on] *= (1 + much[on] * (0.10 + own - 0.42 * gap))[:, None].astype(full.dtype)
    return np.clip(out, 0, 1)


def lock_shade(full, root, tip, much, size=0.017):
    """길게 물결치는 가슴 털은 가닥의 등이 밝고 가닥 사이가 어둡다(골든 리트리버). tip: 털끝의 자리. 털이 누운 쪽으로 길쭉한 가닥마다
    밝기를 달리한다. much: 털마다의 세기(0~1)"""
    on = np.flatnonzero(much > 0.02)
    if len(on) < 200:
        return full
    r = np.random.default_rng(7)
    way = tip[on] - root[on]
    way = way / np.maximum(np.linalg.norm(way, axis=1, keepdims=True), 1e-5)
    at = root[on] - 0.55 * (root[on] * way).sum(1, keepdims=True) * way
    _, first = np.unique(np.floor(at / size).astype(int), axis=0, return_index=True)
    far, who = cKDTree(at[first] + r.normal(0, 0.2 * size, (len(first), 3))).query(at, k=2)
    gap = step(0.35, 0.0, np.float32((far[:, 1] - far[:, 0]) / size))
    own = r.normal(0, 0.09, len(first))[who[:, 0]]
    out = full.copy()
    out[on] *= (1 + much[on] * (0.10 + own - 0.38 * gap))[:, None].astype(full.dtype)
    return np.clip(out, 0, 1)


def ear_locks(full, root, ear, skull, top, long):
    """머리털을 길러 덮은 귀(시추, 말티즈)는 뿌리 쪽이 머리털에 덮여 머리와 이어지고, 밝은 가닥과 짙은 가닥이 섞여 있다. 한 가지 색으로 두면
    귀만 따로 붙인 것처럼 보인다. top, long: 귀뿌리의 높이와 귀의 길이(m), skull: 정수리와 볼의 털인지"""
    at = np.flatnonzero(ear > 0.3)
    if len(at) < 200 or skull.sum() < 200:
        return full
    r = np.random.default_rng(11)
    # 가닥은 위에서 아래로 흐르므로 높이는 거의 안 본다
    spot = root[at] * np.array([1, 1, 0.16])
    first = spot[r.choice(len(at), min(len(at), 160), replace=False)]
    _, who = cKDTree(first).query(spot)
    own = r.normal(0, 1, len(first))[who]
    down = (top - root[at, 2]) / long + 0.16 * own + r.normal(0, 0.05, len(at))
    k = ear[at] * step(0.85, 0.10, np.float32(down)) * 0.75
    head, here = (
        np.log(np.maximum(np.median(full[skull], 0), 1e-3)),
        np.log(np.maximum(full[at], 1e-3)),
    )
    mid = np.log(np.maximum(np.median(full[at], 0), 1e-3))
    out = full.copy()
    out[at] = np.exp(
        here
        + (k * np.clip((head - mid).mean(), -0.5, 0.7))[:, None]
        + (0.16 * own * ear[at])[:, None]
    )
    return np.clip(out, 0, 1)


def lip_blot(full, zone, lips, much):
    """벌린 입과 혀의 검은색이 입가의 털에 얼룩으로 묻는다(차우차우). 주둥이의 가운데 색보다 훨씬 어두운 곳을 되돌린다"""
    w = zone[:, ZONES.index("주둥이")]
    if much < 0.05 or w.sum() < 50:
        return full
    color = lab(full)
    now = middle(color, w)
    k = much * w * (1 - lips) * step(8, 20, np.float32(now[0] - color[:, 0]))
    return unlab(color + k[:, None] * (now - color)).astype(full.dtype)


def cream(full, zone, lips, much):
    """무늬가 없는 견종(차우차우)의 옅은 털은 회색이 아니라 크림색이다. 그늘이 회색 얼룩으로 남으면 늙고 지저분해 보인다.
    much: 그런 강아지인 정도"""
    face = zone[:, :HEAD].sum(1)
    if much < 0.05 or face.sum() < 50:
        return full
    color = lab(full)
    now = middle(color, face)
    much = (
        much
        * float(step(24, 16, np.float32(np.hypot(*now[1:]))))
        * float(step(58, 68, np.float32(now[0])))
    )
    if much < 0.05:
        return full
    short = np.maximum(now[0] - 5 - color[:, 0], 0)
    color[:, 0] += much * 0.55 * face * (1 - lips) * short
    tint = np.array([0.030, 0.145]) * (color[:, :1] + 10)
    color[:, 1:] += much * 0.75 * (np.maximum(tint, color[:, 1:]) - color[:, 1:])
    return same_hue(color).astype(full.dtype)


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


def show_black(full, light, shine):
    """새까만 털은 사진에서도 윤기 덕에 눈, 코, 주름이 보인다. 3D의 털은 윤기가 약해서 사진의 가운데 색 그대로 칠하면 얼굴이
    통째로 안 보인다. 아주 어두운 털만 조금 들어 올린다"""
    shine = shine[:, None] * KEY
    color = lab(on_screen(full * light + shine))
    dark = np.flatnonzero(color[:, 0] < 24)
    if not len(dark):
        return full
    goal = color[dark]
    goal[:, 0] = 8 + goal[:, 0] * 16 / 24
    out = full.copy()
    out[dark] = np.maximum(full[dark], hair_color(unlab(goal), light[dark], shine[dark]))
    return out


def neighbors(root, normal):
    """fix_colors가 둘레와 반대쪽을 볼 때 쓰는 털 9천 올: (그 번호들, 털마다 가까운 24올까지의 거리와 그 순서, 털마다 반대쪽에서 가장 가까운 것)"""
    few = np.random.default_rng(2).permutation(len(root))[:9000]
    here = np.c_[root, normal * 0.012].astype(np.float32)
    twin = nearest(here[few], here * np.float32([-1, 1, 1, -1, 1, 1]))[1]
    return few, *nearest(here[few], here, 24), twin


def fix_colors(
    full,
    light,
    shine,
    root,
    normal,
    zone,
    photo,
    white,
    only,
    cream,
    solid,
    close,
    usual=(1.0, 0.0),
    greyish=False,
):
    """칠이 끝난 털 색(full)을 화면에서 사진과 같은 색으로 보이게 고친다.
    light: 털마다 화면에서 받는 빛(색마다), shine: 색과 상관없이 더해지는 윤기, normal: 겉면의 방향, zone: 털의 ZONES 비중.
    photo: 사진의 칸마다 (색, ZONES의 비중, 어느 사진인지)와, 사진마다 얼굴이 보이는 정도.
    white: 흰 털이 있는 강아지인 정도(0~1), only: 온몸이 흰 강아지인 정도, cream: 온몸이 크림색인 강아지인 정도,
    solid: 흰색이 아닌 한 가지 색 강아지인 정도, close: neighbors의 답,
    usual: 털색 이름의 보통 밝기(빛의 세기)와 한 가지 색인 정도, greyish: 흰 털 말고 다른 색 털도 뚜렷한 강아지인지"""
    color, photo_zone, which, face = photo
    shine = shine[:, None] * KEY
    photo_zone = photo_zone.copy()
    top = max(face.values())
    photo_zone[:, :HEAD] *= np.array([face[k] / top for k in which])[
        :, None
    ]  # 얼굴 색은 얼굴이 잘 보이는 사진을 따른다
    seen = same_light(lab(color), photo_zone, which)
    lighter = best_light(
        lab(color), seen, photo_zone.sum(1), which, white, lab(np.full(3, usual[0]))[0], usual[1]
    )
    lighter = lighter + sunlit(lab(color), photo_zone.sum(1), which)
    sky = step(-3, -9, np.float32(seen[:, 2]))  # 검은 털의 윤기에 비친 하늘
    blue = seen, sky, photo_zone.copy()
    if ((1 - sky) * photo_zone.sum(1)).sum() > 0.3 * photo_zone.sum():
        photo_zone *= (1 - sky)[:, None]
    warm = solid * (
        1 - white
    )  # 흰 털이 없는 한 가지 색 강아지인 정도. 흰 강아지의 노란 기운은 조명이다
    seen = burnt(color, fur_only(seen, warm), photo_zone.sum(1), warm)
    seen = even_shade(seen, photo_zone, solid)
    made = lab(on_screen(full * light + shine)) + [HIDDEN, 0, 0]
    view = np.clip(normal @ np.array([[0, 1, -1], [-1, 0, 0], [0.15, 0.15, 0.15]]), 0.05, 1).max(1)
    few, far, near, twin = close
    share = np.exp(-((far / 0.010) ** 2)) + 1e-6
    calm = fast.blend(made[few], near, share) / share.sum(1)[:, None]
    # 얼굴 한쪽에만 있는 어두운 자리가 사진의 그 부위에는 거의 없으면 무늬가 아니라 윤곽 밖의 배경이나 그늘이다. 반대쪽 색으로 바꾼다
    other = calm[few][twin]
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
    move, alone, told = moves(
        seen, photo_zone, made, zone, view, calm, white, only, cream, solid, greyish
    )
    log.debug("사진 색에 맞춤 %s", told)
    # 갈래째 옮기다 사진에 없는 짙은 색이 되지 않게 한다. 사진에 작게 찍힌 무늬는 둔다
    vivid = zone @ zone_top(np.hypot(seen[:, 1], seen[:, 2]), photo_zone) + 3
    vivid += alone * np.maximum(np.hypot(calm[:, 1], calm[:, 2]) + 2 - vivid, 0)
    goal = fur_only(np.clip(made + move, [HIDDEN, -128, -128], [98 + HIDDEN, 127, 127]), warm)
    goal[:, 1:] *= np.minimum(1, vivid / np.maximum(np.hypot(goal[:, 1], goal[:, 2]), vivid))[
        :, None
    ]
    goal = feathers(goal, seen, photo_zone, zone, root, normal, solid)
    # 검은 털과 흰 털은 그대로 두고 색이 있는 털만 환한 사진에 맞춘다. 한 가지 색 강아지의 색 없는 털은 같은 털이 칙칙하게 찍힌 것이다
    dull = np.maximum(step(6, 16, np.hypot(goal[:, 1], goal[:, 2])), solid) * step(
        92, 74, goal[:, 0]
    )
    goal = goal + lighter * dull[:, None]
    gain = dim_white(lab(color), photo_zone.sum(1), white * (1 - solid))
    tan = step(6, 16, np.hypot(goal[:, 1], goal[:, 2])) * step(80, 66, goal[:, 0])
    much = gain ** (tan / 3)
    goal = np.c_[(goal[:, 0] + 16) * much - 16, goal[:, 1:] * much[:, None]]
    log.debug("환한 사진에 맞춤 %s, 흰 털이 어두운 만큼 %.2f배", lighter.round(1), gain)
    goal = shaded_legs(goal, seen, photo_zone, zone)
    goal = deep_red(goal, seen, photo_zone.sum(1), solid)
    goal = soft_back(goal, zone, solid)
    ear = zone[:, ZONES.index("귀")] > 0.5  # 귀 안쪽에는 분홍 살이 비친다
    goal[~ear | (goal[:, 0] < 45)] = not_red(goal[~ear | (goal[:, 0] < 45)])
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
