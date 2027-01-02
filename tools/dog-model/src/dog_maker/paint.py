"""사진 색을 털로 옮긴다. 얼굴은 사진을 찍은 각도로 그대로 비추고, 몸은 부위가 같은 자리를 찾아(known_dogs) 옮긴다."""

import logging
from dataclasses import replace
from functools import partial

import numpy as np
from PIL import Image
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from . import eyes, fast, head_shape, known_dogs, like_photo, on_gpu, same_place, shape, white
from . import ndimage as nd
from .breeds import Ctx, rig_jaw
from .cam import Ro, fit_body, proj, turn
from .cutout import crop, crop_mask
from .dino import CELL
from .fit_face import mix
from .later import Later
from .memory import in_pieces
from .shape import (
    CORES,
    PARTS,
    V,
    along_tail,
    eye_gap,
    fold,
    halves,
    length,
    lid_corner,
    nearest,
    nrm,
    rows,
    step,
    weights,
)
from .stopping import check
from .table import (
    ALWAYS_MASKED,
    BLACK_EARS,
    BLUE_EYED,
    BROWN_NOSED,
    DARK_BACK,
    FLECKED,
    MASKED,
    PATTERNED,
    SPOTTED,
)

log = logging.getLogger(__name__)
NEVER_WHITE = (
    "labrador retriever",
    "golden retriever",
)  # 가장 옅은 털도 흰색이 아니라 크림색인 견종
PALE_MUZZLE = (
    *NEVER_WHITE,
    "pembroke welsh corgi",
)  # 주둥이의 털이 검지 않은 견종. 검은 것은 벌린 입이 묻은 것이다
V_ = V
lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
ENC = lambda a: np.where(
    a <= 0.0031308, a * 12.92, 1.055 * np.clip(a, 0, None) ** (1 / 2.4) - 0.055
)
LUM = np.array([0.2126, 0.7152, 0.0722])
LIN = lin(np.arange(256) / 255.0)


def rgb(a):
    """사진의 색(0~255)을 빛의 세기(0~1)로. 256가지뿐이라 미리 계산한 표에서 찾는다"""
    if on_gpu.on():
        return on_gpu.to_gpu(LIN)[a]
    return fast.pick(LIN, np.asarray(a))


def glow(b, alb, ao):
    """털마다 화면에서 받는 빛의 세기(색마다). dog.js의 shade와 같은 식이고, 털끝 쪽 절반의 평균이다"""
    return _glow(b.arr("nor"), np.array(b.h["sun"], float), alb, ao)


@on_gpu.run
def _glow(n, sun, alb, ao):
    n = n.reshape(-1, 4) / 127.0
    N = nrm(n[:, :3] + 1e-6)
    sun = sun / np.linalg.norm(sun)
    h = (N[:, 1] * 0.5 + 0.5)[:, None]
    w = np.clip((N @ sun + 0.42) / 1.42, 0, 1) ** 2
    K = ao.shape[1]
    sky = np.array([0.40, 0.385, 0.375]) * (1 - h) + np.array([0.70, 0.735, 0.78]) * h
    w = w * np.clip(n[:, 3] * 1.25, 0, 1)

    def some(at):
        o, power = 0.0, 1 - alb[at] * 0.45
        for i in range(3, K):
            t = i / (K - 1)
            a = np.clip(ao[at, i] / 0.62, 0, 1)
            a = a * (0.62 + 0.38 * float(step(0, 0.75, np.float32(t))))
            q = np.array([0.80, 0.73, 0.68])
            q = q + (1 - q) * float(step(0, 0.6, np.float32(t)))
            o = o + q * (
                sky[at] * a[:, None] ** power
                + np.array([1.0, 0.955, 0.89]) * (w[at] * (0.35 + 0.65 * t) * 0.8)[:, None]
            )
        return o / (K - 3)

    return rows(some, len(n))


def sheen(b, pos):
    """털마다 결을 따라 도는 윤기의 세기. dog.js의 털 셰이더와 같은 식이고, 겉면 쪽과 앞쪽 사이에서 본 평균이다. 색과 상관없이 더해져 어두운 털을 회색으로 띄운다"""
    nor = b.arr("nor").reshape(-1, 4)
    sun = np.array(b.h["sun"], float)
    sun /= np.linalg.norm(sun)
    K = pos.shape[1]

    def some(at):
        n = nor[at] / 127.0
        N = nrm(n[:, :3] + 1e-6)
        q = np.stack([pos[at, :, 0], pos[at, :, 2], -pos[at, :, 1]], -1)
        V = nrm(N * 0.7 + np.array([0, 0.12, 0.7]))
        H = nrm(sun + V)
        o = 0.0
        for i in range(3, K):
            t = i / (K - 1)
            T = nrm(q[:, i] - q[:, i - 1] + 1e-9)
            o = o + (1 - np.clip((T * H).sum(1), -1, 1) ** 2) ** 18 * (0.35 + 0.65 * t)
        return o / (K - 3) * 0.05 * 0.86 * np.clip(n[:, 3] * 1.25, 0, 1)

    return rows(some, len(pos))


def lighter(c, at=50):
    """이웃 색 (m, k, 3) 가운데 밝은 절반의 평균. 턱은 바로 위 입술 가까이보다 밝은 볼 쪽 색을 닮는다"""
    L = c @ LUM
    w = L >= np.percentile(L, at, 1)[:, None]
    return (c * w[..., None]).sum(1) / w.sum(1)[:, None]


def not_white(bright, c, white):
    """이웃 색 c에서 고른 밝은 색 bright가 이웃의 가운데 색보다 훨씬 하얗고, 흰 털이 없는 강아지(white가 -1 아래)면
    그 가운데 색. 갈색 주둥이에서 햇빛 받은 몇 올이 밝은 쪽으로 뽑혀 턱이 희게 되지 않게 한다"""
    mid = np.median(c, 1)
    pale, usual = (v[:, 2] / np.maximum(v[:, 0], 1e-3) for v in (bright, mid))
    w = step(0.55, 0.70, pale) * step(0.08, 0.20, pale - usual)
    w = (w * float(step(-0.5, -1.0, np.float32(white))))[:, None]
    return bright * (1 - w) + mid * w


def lip(c, y, white):
    """턱과 볼 아래 털에 이어 줄 위쪽 털 색. 코 가까이(y가 작은 곳)는 밝은 쪽, 뒤로 갈수록 가운데 값"""
    w = step(0.058, 0.034, y.astype(np.float32))[:, None]
    return not_white(lighter(c, 72), c, white) * w + np.median(c[:, :40], 1) * (1 - w)


def sh(n):
    x, y, z = n.T
    return np.stack(
        [np.ones_like(x), x, y, z, x * y, y * z, z * x, x * x - y * y, 3 * z * z - 1], 1
    )


def med_(c, kk, yx):
    """칸마다 강아지 안쪽 점들만의 가운데 색(배경이 섞이지 않게)"""
    return fast.middle(c, nd.binary_erosion(kk, iterations=5), kk, yx, CELL)


say = lambda *a: log.debug(" ".join(str(x) for x in a))


def tone(job):
    """흰 털이 있는 정도(WQ), 흰색이 아니라 크림색 강아지인 정도(CR)"""
    WQ = job.read["white"]
    return WQ, float(
        step(0.70, 0.57, np.float32(job.read["shade"]))
        * step(0.80, 0.95, np.float32(job.read["one"]))
    ) * (WQ > -0.5)


def spot(image, at, r):
    """사진에서 at 둘레 r픽셀 안의 빛의 세기"""
    x0, y0 = (max(int(v - r), 0) for v in at[:2])
    x1, y1 = (max(int(v + r) + 2, 0) for v in at[:2])
    part = np.asarray(image)[y0:y1, x0:x1]
    y, x = np.mgrid[y0 : y0 + part.shape[0], x0 : x0 + part.shape[1]]
    return rgb(part[np.hypot(x - at[0], y - at[1]) < r])


def expose(c, ex, tg):
    """사진 색을 밝힌다. 어두운 사진을 밝힐 때도 검은 무늬는 검게 둔다"""
    c = c * ex / tg
    return c * (1 + (tg - 1) * step(0.006, 0.030, (c @ LUM).astype(np.float32)))[..., None]


def around(mask, edge):
    """강아지가 다 들어가는 네모를 사방으로 edge만큼 넓힌 자리. 여기만 계산해도 강아지 안쪽의 답은 사진 전체로 한 것과 같다"""
    y, x = (np.flatnonzero(mask.any(axis)) for axis in (1, 0))
    return (
        slice(max(y[0] - edge, 0), y[-1] + edge + 1),
        slice(max(x[0] - edge, 0), x[-1] + edge + 1),
    )


def inner(mask, edge):
    """강아지 자리의 가장자리를 edge칸 깎는다"""
    part, out = around(mask, 0), np.zeros_like(mask)
    out[part] = nd.binary_erosion(mask[part], iterations=edge)
    return out


def depth(mask):
    """강아지 안쪽의 점마다 가장자리까지의 거리(px)"""
    part, out = around(mask, 1), np.zeros(mask.shape)
    out[part] = nd.distance_transform_edt(mask[part])
    return out


def brighten(image, mask, ex, tg):
    """강아지 자리만 expose로 밝힌 사진. 바깥은 어차피 회색으로 지운다(crop)"""
    pixels = np.array(image)
    pixels[mask] = _bright(pixels[mask], ex, tg)
    return pixels


def _bright(pixels, ex, tg):
    return (np.clip(ENC(expose(rgb(pixels), ex, tg)), 0, 1) * 255).astype(np.uint8)


def blurred(image, mask, ex, tg, wide):
    """expose로 밝히고 강아지 안쪽끼리만 섞어 조금 흐린 사진. 강아지에서 먼 곳은 0"""
    part, out = around(mask, int(4 * wide) + 2), np.zeros((*mask.shape, 3))
    out[part] = _blurred(np.asarray(image)[part], mask[part], ex, tg, wide)
    return out


@on_gpu.run
def _blurred(pixels, mask, ex, tg, wide):
    pixels = expose(rgb(pixels), ex, tg)
    return (
        np.stack([nd.gaussian_filter(pixels[..., t] * mask, wide) for t in range(3)], -1)
        / np.maximum(nd.gaussian_filter(mask.astype(float), wide), 1e-3)[..., None]
    )


def strands_contrast(image, mask, inside):
    """털 가닥의 밝고 어두운 차이: 조금 흐린 밝기와 많이 흐린 밝기의 차이. inside: 가장자리를 3칸 깎은 mask"""
    wide = max(3.0, mask.sum() ** 0.5 / 70)
    part = around(mask, int(4 * wide) + 2)  # gaussian_filter가 보는 가장 먼 곳까지
    return _contrast(np.asarray(image)[part], inside[part], wide)


def _contrast(pixels, inside, wide):
    w = inside.astype(float)
    light = np.log(rgb(pixels) @ LUM + 0.004) * w
    fine, rough = (
        nd.gaussian_filter(light, t) / np.maximum(nd.gaussian_filter(w, t), 1e-3)
        for t in (wide / 5, wide)
    )
    return np.median(np.abs(fine - rough)[w > 0]) / 0.6745


def exposure(im):
    """어둡게 찍힌 사진을 얼마나 밝힐지"""
    L = rgb(im.resize((160, 160))) @ LUM
    return float(np.clip((0.72 / max(np.percentile(L, 96), 0.05)), 1, 2.2) ** 0.6)


def green(pixels):
    """강아지의 점마다 풀빛이 도는 정도. 털이 거의 안 보이면 None"""
    z = pixels / 255.0
    z = z[z.mean(1) > 0.2]
    return (z[:, 1] - (z[:, 0] + z[:, 2]) / 2) / z.mean(1) if len(z) > 100 else None


def matte(image, mask, black, sure=0.0):
    """검은 강아지의 사진에서 털 색이 아닌 밝은 자리를 검은 털의 밝기로 낮춘 사진. 그대로 칠하면 흰 얼룩이 있는 강아지가 된다.
    반들거리는 짧은 털에 햇빛이나 플래시가 번쩍이면 회색이나 흰색으로 찍힌다. 윤기만으로는 몸의 2%까지만 그렇게 찍혀서(검은 강아지 사진 31장),
    그보다 훨씬 많은 사진에서만 고치고, 그때는 하얗게 바랜 황갈색 점도 보통 밝기로 낮춘다. 뒤집힌 귀의 분홍 속살은 늘 고친다.
    black: 짧은 털이 검고 흰 털이 없는 강아지인 정도(0~1), sure: 흰 털이 없는 것이 뚜렷한 정도(0~1). 그러면 가슴이나 어깨에만
    조금 번쩍인 것도 흰 무늬가 아니니 낮춘다"""
    if black < 0.01:
        return image
    pixels = np.array(image)
    color = np.float32(like_photo.lab(rgb(pixels[mask])))
    light, a, b = color.T
    plain = step(16, 10, np.hypot(a, b))
    glare = float(step(0.03, 0.07, np.float32((plain * (light > 60)).mean())))
    # 푸른 하늘빛에 찍힌 황갈색 주둥이도 붉은 기운만 남지만, 살보다 어둡다
    pink = step(4, 8, a) * step(1.3, 1.0, b / np.maximum(a, 1)) * step(24, 18, a)
    pink = pink * step(45, 60, light)
    dark = light[(plain > 0.5) & (light < 45)]
    if len(dark) < 100:
        return image
    dark = np.median(dark) + 6
    shiny = np.maximum(glare, sure * step(45, 62, light))
    down = black * np.maximum(shiny * plain, pink) * np.maximum(light - dark, 0)
    down = np.maximum(down, black * glare * np.maximum(light - 48, 0))
    log.debug(
        "검은 털에 번쩍인 빛 %.2f, 검은 털의 밝기 %.0f, 낮춘 자리 %.3f",
        glare,
        dark,
        (down > 5).mean(),
    )
    keep = 1 - 0.85 * down / np.maximum(light, 1)
    fade = np.maximum(plain, pink)[:, None]
    color[:, 0] *= keep
    color[:, 1:] *= 1 - fade * (1 - keep[:, None])
    pixels[mask] = np.uint8(np.clip(ENC(like_photo.unlab(color)), 0, 1) * 255)
    return Image.fromarray(pixels)


def black_coat(read):
    """바탕이 검고 흰 털이 없는 강아지인 정도(0~1)"""
    black, white = np.float32(read["black"]), np.float32(read["white"])
    return float(step(0.40, 0.60, black) * step(-1.0, -2.0, white))


def look_alone(job, k):
    """사진 k에서 3D가 없어도 알 수 있는 것 → (오려 낸 강아지, 돌린 것마다 (횟수, 칸마다의 특징, 거의 다 강아지인 칸),
    칸마다 미리 만들어 둔 강아지들과 닮은 정도, 강아지인 점들의 색, 그 밖에 look이 답에 그대로 담는 것들)"""
    cut = job.cut[k]()
    short = np.average(
        [p["attr"][14] - max(p["attr"][15:20]) for p in job.read["photos"].values()],
        weights=[p["trust"] for p in job.read["photos"].values()],
    )  # 짧고 매끈한 털인 정도
    black = black_coat(job.read) * step(0.0, 0.15, np.float32(short))
    sure = step(-2.0, -2.8, np.float32(job.read["white"]))
    cut = replace(cut, image=matte(cut.image, cut.mask, float(black), float(sure)))
    im, m = cut.image, cut.mask
    # 특징은 밝히기 전에 본 것이다. 밝기는 특징을 거의 안 바꾼다
    turns = [
        (r, f, solid(crop_mask(np.rot90(m, r), len(f) * CELL, cut.box[r])))
        for r in (0, 1, 3, 2)
        if (f := cut.seen.get(r)) is not None
    ]
    like = known_dogs.alike([f[km] for _, f, km in turns])
    tip = white_tail_tip(rgb(im), m, job.found[k].points * im.width / job.found[k].image.width)
    pixels, inside = np.asarray(im), inner(m, 3)
    more = inner(inside, 1) if inside.any() else inside
    fur = pixels[inside]
    rest = rgb(pixels[more]), depth(m), strands_contrast(im, m, inside), tip, green(fur)
    return cut, turns, like, rgb(fur), rest


def look_ahead(job):
    """look_alone을 사진마다 한다. 얼굴을 맞추는 동안 쉬는 코어에서 미리 해 둔다 → 사진마다 답을 주는 함수"""
    return {k: Later(partial(look_alone, job, k)) for k in job.cut}


def light_color(job, im, dog, cam, B):
    """조명의 색. 까만 코에 도는 색은 조명 탓이지만, 갈색 코인 품종(비즐라)에서는 코의 색이라 보지 않는다. 그러지 않으면
    적갈색 털에서 붉은 기운을 빼서 연한 노란색 강아지가 된다"""
    colored = float(step(0.8, -1.5, np.float32(tone(job)[0])))
    breeds = zip(*mix(job.read["breeds"], job.weight_kg), strict=True)
    if cam is None or sum(v for n, v in breeds if n in BROWN_NOSED) > 0.5:
        return white.cast(im, dog=dog, colored=colored)
    return white.cast(im, cam["cam"], cam["f"], B.NOSE, B.NOSE_S[0], dog, colored)


def look_at(job, k, cam, B, alone):
    """look에서 사진 k 한 장으로 하는 일 → (오려 낸 강아지, EX, TG, 밝힌 그림,
    돌린 것마다 (횟수, 칸마다의 특징, 거의 다 강아지인 칸), 닮은 정도, IN, EDGE, bp, tips, greens)"""
    cut, turns, like, near, rest = alone
    im, m = cut.image, cut.mask
    # 흰 털이 없는 강아지는 사진을 덜 밝힌다
    xp = 0.45 + 0.55 * float(step(-3.0, -0.5, np.float32(tone(job)[0])))
    cast = light_color(job, im, m, cam, B)
    ex = exposure(im) ** xp * cast[0]
    # 어두운 곳에서 찍힌 사진: 털색 이름의 보통 밝기보다 많이 어두우면 그만큼 밝힌다. 사람은 어두운 방의 황갈색 강아지를 황갈색으로 본다
    a = float(np.median((near * ex) @ LUM))
    bg = rgb(np.asarray(im)[~m][::7]) @ LUM
    lit_ = 0.30 + 0.70 * float(
        step(0.28, 0.10, np.float32(np.median(bg) if len(bg) > 200 else 0.2))
    )  # 배경이 밝은 사진은 어두운 방이 아니라 털이 진한 것이다
    tg = float(
        np.clip(
            (job.read["shade"] / max(a, 0.004) / 1.25)
            ** (
                (0.35 + 0.30 * float(step(0.03, 0.08, np.float32(job.read["shade"]))))
                * float(step(0.35, 0.80, np.float32(job.read["one"])))
                * lit_
            ),
            1,
            2.4,
        )
    )
    ex = ex * tg
    say(
        k,
        "어두운 사진 밝힘",
        round(tg, 2),
        "강아지",
        round(a, 3),
        "보통",
        round(job.read["shade"], 3),
        "한 색",
        round(job.read["one"], 2),
    )
    bright = brighten(im, m, ex, tg)
    return cut, ex, tg, bright, turns, like, *rest


def look(job, C_, B):
    """색을 칠할 때 쓸 것 가운데 사진에서만 나오는 것: 밝힐 정도(EX, TG), 강아지 안쪽 색(IN)과 그 밝기(lit), 가장자리까지의 거리(EDGE),
    털 가닥의 밝고 어두운 차이(bp), 꼬리 끝이 흰지(tips), 풀빛이 도는 정도(greens), 닮은 강아지들의 칸(LIKE).
    사진의 칸마다: 어느 사진인지(Wn), 사진 속 자리(PX), 줄과 칸 번호(YX), 색(C), LIKE의 칸마다 닮은 정도(S_).
    털이 없어도 되는 일이라 몸을 만들고 털을 심는 동안 같이 한다"""
    names = list(job.ahead)  # 미리 못 한 사진은 여기서 여러 코어로 나눠 한다
    each = shape.each(lambda k: look_at(job, k, C_.get(k), B, job.ahead[k]()), names)
    cuts, EX, TG, im1, SH, like, IN, EDGE, bp, tips, greens = (
        dict(zip(names, one, strict=True)) for one in zip(*each, strict=True)
    )
    ph = {k: (c.image, c.mask) for k, c in cuts.items()}
    LIKE = known_dogs.choose(list(like.values()))
    F = known_dogs.looks(LIKE)

    def cells(k):
        """사진 k의 칸들 → (LIKE의 칸마다 닮은 정도, 색, 줄과 칸 번호, 사진 속 자리)"""
        rr, best = SH[k], None
        for r, f, km in rr:
            s_, s = alike(F, f[km])
            if best is None or s > best[0] + 0.01:
                best = s, s_, np.argwhere(km), r, len(f) * CELL
        s, s_, yx, r, side = best
        c, kk, bx = crop(np.rot90(im1[k], r), np.rot90(ph[k][1], r), side, cuts[k].box[r])
        c = np.asarray(c)
        say(k, "짝 점수", round(float(s), 3), "돌림", r * 90)
        at = np.array(bx[:2]) + (yx[:, ::-1] + 0.5) * CELL * (bx[2] - bx[0]) / len(c)
        return s_, med_(c, kk, yx), yx * (1 if len(rr) == 1 else 45 / 32), at

    S_, Cc, YX, PX = zip(*shape.each(cells, names))
    Wn = [k for k, at in zip(names, PX) for _ in at]
    PX = dict(zip(names, PX))
    C = lin(np.concatenate(Cc) / 255.0)
    YX, S_ = np.concatenate(YX), np.hstack(S_)
    bp, tips, greens = (list(one.values()) for one in (bp, tips, greens))
    lit = photo_light(IN, EX, one_color(job) > 0, tone(job)[1] > 0)
    return ph, EX, TG, IN, lit, EDGE, bp, tips, greens, LIKE, np.array(Wn), PX, YX, C, S_


def one_color(job):
    """온몸이 한 색인 강아지인 정도(0~1)"""
    if job.read["breeds"][0][0] in PATTERNED:
        return 0.0
    return max(
        float(step(1.0, 2.2, np.float32(job.read["solid"]))),
        0.75 * float(step(0.97, 0.99, np.float32(job.read["one"]))),
        # 푸들은 거의 모두 한 가지 색이다. 귀 밑의 그늘과 햇빛 받은 다리가 다른 색 털로 남지 않게 한다
        0.75
        * ("poodle" in job.read["breeds"][0][0])
        * float(step(0.92, 0.96, np.float32(job.read["one"])))
        * float(step(0.2, 0.6, np.float32(job.read["solid"]))),
    )


def photo_light(IN, EX, one, cream):
    """사진마다 강아지 안쪽 색(IN)의 가운데 밝기, 밝힌 뒤의 가운데 밝기(로그), 털의 색기.
    뒤의 둘은 한 색(one), 크림색(cream) 강아지만 잰다"""
    middle, lit, tints = {}, {}, []
    for k, color in IN.items():
        light = color @ LUM
        middle[k] = float(np.median(light))
        if one:
            lit[k] = float(np.median(np.log(color * EX[k] @ LUM + 2e-3)))
        if one and cream:  # 하얗게 날아간 곳과 그늘을 뺀 털의 색기
            low, high = np.percentile(light, 30), np.percentile(light, 75)
            fur = color[(light > low) & (light < high) & (color.max(1) < 0.90)]
            if len(fur) > 300:
                tints.append(np.median(fur / (fur @ LUM)[:, None], 0))
    return middle, lit, tints


@on_gpu.run
def alike(ours, seen):
    """칸끼리 닮은 정도와, 가장 닮은 것들의 평균"""
    s = ours @ seen.T
    return s, s.max(0).mean()


@on_gpu.run
def nearness(a, b, wide):
    """a의 자리마다 b의 자리들과 가까운 정도(1이면 같은 자리). wide: 이만큼 떨어지면 0.6이 된다(px)"""
    x, y = ((a[:, None, i] - b[None, :, i]).astype(np.float32) for i in (0, 1))
    return np.exp(-(x * x + y * y) / np.float32(2 * wide**2))


def one_photo(score, at, up):
    """털(자리 at, 방향 up)마다 어느 사진의 색을 쓸지. score: 사진마다 털이 잘 보이는 정도 → 사진마다의 비중.
    털마다 따로 고르면 조금씩 어긋난 두 사진이 번갈아 나와 볼에 얼룩이 진다. 둘레 2cm에서 더 잘 보이는 사진 한 장을 같이 쓴다"""
    few = np.random.default_rng(0).permutation(len(at))[: len(at) // 6 + 1]
    here = np.c_[at, up * 0.012].astype(np.float32)
    tree = cKDTree(here[few])

    def blend(values, to, k, wide):
        d, i = tree.query(to, k=min(k, len(few)), workers=CORES)
        a = np.exp(-((d / wide) ** 2)) + 1e-6
        return [(v[i] * a).sum(1) / a.sum(1) for v in values]

    # 여섯에 하나만 둘레를 넓게 보고, 나머지는 가까운 넷을 이어 쓴다
    wide = np.stack(blend(blend([s[few] for s in score], here[few], 60, 0.014), here, 4, 0.004))
    share = (wide / np.maximum(wide.max(0), 1e-6)) ** 14
    return np.stack(score) ** 4 * np.maximum(share, 1e-5)


def grazed(light, sight, facing, at, head):
    """얼굴 털(자리 at)마다 그 사진을 빼야 하는 정도(사진마다 0~1).
    볼을 비스듬히 스쳐 본 사진에는 볼 자리에 옆의 귀가 찍힌다. 더 바로 본(facing) 사진보다 훨씬 어두우면 그 둘레 2cm에서 뺀다"""
    clear = sight > 0.3
    lit = np.log(light + 0.02)
    gap = np.where(clear, lit, -9).max(0) - np.where(clear, lit, 9).min(0)
    clash = np.flatnonzero(head & (clear.sum(0) > 1) & (gap > 0.7))
    if len(clash) <= 30:
        return np.zeros_like(light, np.float32)
    best = np.where(clear, facing, -1)[:, clash]
    pale = lit[:, clash][best.argmax(0), np.arange(len(clash))]
    best = best.max(0)
    d, j = cKDTree(at[clash]).query(at, k=12, distance_upper_bound=0.02, workers=CORES)
    near = d < 0.02
    drop = []
    for see, to, lit_ in zip(clear, facing, lit):
        off = np.r_[(best - to[clash] > 0.15) & see[clash] & (pale - lit_[clash] > 0.5), False]
        part = (off[j] & near).sum(1) / np.maximum(near.sum(1), 4)
        drop.append(
            step(0.4, 0.7, part.astype(np.float32)) * step(0.95, 0.80, to.astype(np.float32))
        )
    return np.stack(drop)


def ear_core(at, ear, cell, edge=(0.15, 0.55)):
    """귀의 털마다, 사진에 비친 3D 귀의 테두리에서 얼마나 안쪽인지(0~1). 귀가 아닌 털은 1.
    3D 귀가 사진 속 귀보다 조금만 커도 테두리에는 뒤의 목이나 볼 색이 비친다. at: 사진 속 자리, cell: 3mm가 몇 픽셀인지"""
    out = np.ones(len(at))
    if ear.sum() < 200:
        return out
    c = np.int32((at[ear] - at[ear].min(0)) / cell) + 3
    size = c.max(0) + 4
    if size.max() > 400:
        return out
    grid = np.zeros(size, bool)
    grid[c[:, 0], c[:, 1]] = True
    deep = nd.distance_transform_edt(nd.binary_closing(grid, iterations=2))
    out[ear] = step(*edge, np.float32(deep[c[:, 0], c[:, 1]] / min(deep.max(), 4.5)))
    return out


def white_tail_tip(image, mask, points):
    """옆모습 사진에서 몸 뒤로 나온 꼬리의 끝이 흰지. 꼬리가 안 보이면 None. image: 빛의 세기, points: 관절.
    꼬리 끝은 가늘어서 칸(DINO)마다 읽는 색에는 안 잡힌다. 강아지에서 가는 곳만 남겨 엉덩이 뒤쪽 것을 본다"""
    shoulder, hip = points[[5, 6]].mean(0), points[[11, 12]].mean(0)
    part = around(mask, 0)
    image, mask = image[part], mask[part]
    shoulder, hip = (at - (part[1].start, part[0].start) for at in (shoulder, hip))
    y, x = np.nonzero(mask)
    long = shoulder[0] - hip[0]
    if abs(long) < 0.28 * np.ptp(x):
        return None
    r = max(2, int(0.035 * mask.sum() ** 0.5))
    away = nd.distance_transform_edt(np.pad(mask, 1))[1:-1, 1:-1]
    thick = nd.distance_transform_edt(away <= r) <= r + 2
    parts, _ = nd.label(mask & ~thick)
    best = None
    for part, box in enumerate(nd.find_objects(parts), 1):
        y_, x_ = (at + side.start for at, side in zip(np.nonzero(parts[box] == part), box))
        behind = (hip[0] - x_.mean()) / long
        if len(y_) < 0.0015 * mask.sum() or behind < 0.04:
            continue
        near = tuple(slice(max(side.start - 3, 0), side.stop + 3) for side in box)
        touch = nd.binary_dilation(parts[near] == part, iterations=2) & mask[near] & thick[near]
        if y_.max() > y.max() - 0.08 * np.ptp(y) or nd.label(touch)[1] > 1:  # 가는 뒷다리
            continue
        if best is None or len(y_) > len(best[0]):
            best = y_, x_
    if best is None:
        return None
    y_, x_ = best
    far = np.hypot(x_ - hip[0], y_ - hip[1])
    color = image[y_, x_][far >= np.percentile(far, 50)]
    light = color @ LUM  # 가장자리에는 배경이 섞인다
    color = np.median(color[light >= np.median(light)], 0)
    white = np.percentile(image[mask] @ LUM, 85)
    return bool(color @ LUM > 0.25 * white and color[2] > 0.55 * color[0])


def lopsided(L, seen, twin):
    """얼굴 왼쪽과 오른쪽의 무늬가 다른 정도(0~1). 양쪽이 다 잘 보이는 털(seen)의 밝기 L을 반대쪽 짝의 밝기 twin과 견준다"""
    if seen.sum() < 200:
        return 0.0
    gap = np.abs(np.log((L[seen] + 0.02) / (twin[seen] + 0.02)))
    return float(step(0.08, 0.22, np.float32((gap > 0.55).mean())))


def solid(kk):
    """DINO의 칸마다 거의 다 강아지인지"""
    return nd.uniform_filter(kk.astype(float), CELL)[7::CELL, 7::CELL] > 0.75


def black_fur(at, up, collar, light, torso):
    """사진 속 검은 칸(자리 at)이 그늘이 아니라 검은 털인 정도(0~1). 빛은 위에서 와서 등처럼 위를 보는 자리(up)에는
    그늘이 안 진다. 거기까지 이어진 덩어리는 털로 본다. 어느 부위든 흰 털의 1%쯤으로 새까만 큰 덩어리도 그늘일 수 없어 털이다.
    색기 없이 검은 옆구리(torso)의 큰 무늬는 등까지 안 이어져도, 흰 털에 견준 밝기(light)가 그늘로는 안 나올 만큼 검으면 털이다. 목줄 바로 옆(collar)의 작은 덩어리는 덜 지워진 목줄이다"""
    d = np.abs(at[:, None] - at[None]).max(-1)
    of = connected_components(d < 1.5 * d[d > 0].min())[1]
    fur = np.zeros(len(at))
    for g in range(of.max() + 1):
        z = of == g
        fur[z] = (
            max(
                step(0.15, 0.35, np.float32(up[z].mean())),
                step(0.018, 0.010, np.float32(np.median(light[z])))
                * step(12, 24, np.float32(z.sum())),
                step(0.040, 0.028, np.float32(np.median(light[z])))
                * step(0.6, 0.8, np.float32(torso[z].mean()))
                * step(8, 20, np.float32(z.sum())),
            )
            * step(3, 8, np.float32(z.sum()))
            * step(0.6, 0.3, np.float32(collar[z].mean()))
        )
    return fur


def same_brown(colors, seen):
    """사진마다 얼굴 털의 색 colors에서 갈색 털이 다른 사진보다 붉은 만큼을 뺀 색. seen: 사진마다 잘 보이는 털.
    색만 옮기고 밝기는 둔다. 갈색이 다 비슷한 강아지는 그대로다"""
    browns = {}
    for k, c in colors.items():
        c = c[seen[k]]
        c = c[(c[:, 2] < 0.45 * c[:, 0]) & (c @ LUM > 0.03)]
        if len(c) > 300:
            light = np.median(c @ LUM)
            browns[k] = light, np.median(np.log(c / (c @ LUM)[:, None] + 1e-3), 0)
    if len(browns) < 2:
        return
    best = max(browns, key=lambda k: browns[k][0])
    goal = browns[best][1]
    for k, (_, own) in browns.items():
        off = goal - own
        red = float(step(0.08, 0.25, np.float32((own[0] - own[1]) - (goal[0] - goal[1]))))
        if k == best or red == 0:
            continue
        c = colors[k]
        w = red * step(0.55, 0.40, (c[:, 2] / np.maximum(c[:, 0], 1e-4)).astype(np.float32))
        new = c * np.exp(off * w[:, None])
        say(k, "붉은 갈색을 맞춤", round(red, 2), np.exp(off).round(2).tolist())
        yield k, new * ((c @ LUM) / np.maximum(new @ LUM, 1e-6))[:, None]


def white_fur(c, much):
    """사진 한 장의 몸 칸들의 색 c에서 흰 털의 색과, 흰 털이 있는 정도(0~1). much: 흰 털이 있는 강아지인 정도"""
    light = c @ LUM
    if len(c) < 15:
        return np.ones(3), 0.0
    top = np.maximum(np.median(c[light >= np.percentile(light, 80)], 0), 1e-3)
    return top, much * float(step(0.62, 0.78, np.float32(top[2] / top[0])))


def white_shade(c, top, white):
    """흰 털의 그늘에 묻은 색을 뺀다. 배와 다리의 그늘에는 나무 바닥과 옆의 갈색 털에서 튄 빛이 묻어 누렇게 찍힌다.
    흰 털(top)보다 어두우면서 조금만 누런 칸은 흰 털의 그늘이고, 갈색 털은 훨씬 누렇다. 환한데 누런 칸은 크림색 털이라 둔다"""
    light = c @ LUM
    blue = c[:, 2] / np.maximum(c[:, 0], 1e-4)
    pale = blue / (top[2] / top[0])
    w = (
        white
        * step(0.42, 0.58, pale.astype(np.float32))
        * step(0.40, 0.52, blue.astype(np.float32))
    )
    w = w * step(0.90, 0.65, (light / (top @ LUM)).astype(np.float32)) * (pale < 1)
    return c * (1 - w[:, None]) + light[:, None] * (top / (top @ LUM)) * w[:, None]


def white_kept(top, white, fix):
    """사진의 빛 색을 얼굴 털에 맞추는 값 fix(색마다, log)에서 흰 털(top)을 물들이는 만큼을 뺀다.
    fix는 거의 갈색 얼굴 털끼리 견준 값이다. 갈색은 같은 털도 사진마다 붉은 정도가 달라, 그 차이를 흰 몸까지 곱하면 흰 털이 누레진다.
    흰 털은 빛 색을 그대로 알려 준다. 맞춘 뒤에 사진에 찍힌 것보다 누레지지 않게 한다. 밝기는 그대로 맞춘다"""
    now = np.log(top + 1e-3)
    tint = now - now[2]  # 빨강과 초록이 파랑보다 센 정도
    over = np.maximum(tint + fix - fix[2] - np.maximum(tint, 0.06), 0)
    kept = fix - white * over
    return kept + np.log((np.exp(now + fix) @ LUM) / (np.exp(now + kept) @ LUM))


def percentile_of(a, count, part):
    """줄마다 작은 것부터 count개만 보고 part(0~1)째 값을 고른다. np.nanpercentile과 답이 같고, 줄마다 따로 부르지 않아 빠르다"""
    a, at = np.sort(a, 1), (count - 1) * part
    low = np.floor(at).astype(int)
    t, r = at - low, np.arange(len(a))
    x, y = a[r, low], a[r, np.minimum(low + 1, count - 1)]
    return np.where(t < 0.5, x + (y - x) * t, y - (y - x) * (1 - t))


@on_gpu.run
def cell_colors(near, placed, unsure, ours, theirs, shaded, face, few, colors):
    """견준 자리(줄)마다 사진의 칸(열)의 색을 얼마나 쓸지 재고, 가장 높은 칸 열 개의 색(colors, 로그)을 섞는다
    → (점수, 열 개의 점수, 섞은 색). near, placed: 닮은 정도와 자리로 더하는 점수, ours, theirs: 자리와 칸의 부위"""
    same = ours @ theirs.T

    def score(some):
        pm = ours[some]
        s = near[some] + placed[some] - unsure
        s -= 0.10 * (1 - same[some])
        s -= 0.22 * np.abs(pm[:, 5:6] - theirs[None, :, 5])
        s -= shaded * (pm[:, 4:5] < 0.6)
        s -= face * ((pm[:, 4:6].sum(1, keepdims=True) < 0.4) * (1 - pm[:, :1] * (1 - few))).astype(
            np.float32
        )
        if on_gpu.on():
            return s, on_gpu.most(s, 10)
        top = np.argpartition(-s, 10, 1)[:, :10]
        return s, np.take_along_axis(top, np.argsort(-np.take_along_axis(s, top, 1), 1), 1)

    s, top = halves(score, len(near))
    st = np.take_along_axis(s, top, 1)
    ww = np.exp((st - st[:, :1]) / 0.018)
    cl = colors[top]
    Lm = np.exp(cl) @ LUM
    med = np.sort(Lm, 1)[:, Lm.shape[1] // 2][:, None]
    ww = ww * np.exp(-((np.log(Lm / med) / 0.6) ** 2))
    return s, st, (cl * ww[..., None]).sum(1) / ww.sum(1)[:, None]


@on_gpu.run
def near_colors(d, i, sure, parts, part, colors):
    """털마다 가까운 칸들(거리 d, 번호 i)의 색을 섞는다. sure, parts, colors: 칸마다 믿는 정도, 부위, 색(로그)"""

    def near_color(at):
        s = np.maximum(d[at, 5:6] * 0.7, 0.006)
        a = np.exp(-((d[at] / s) ** 2)) * sure[i[at]] ** 5
        a = a * ((parts[i[at]] * part[at, None]).sum(2) + 0.02)
        return np.exp(fast.blend(colors, i[at], a) / a.sum(1)[:, None])

    return in_pieces(near_color, len(d))


@on_gpu.run
def clear_shade(pc, at, lit):
    """다리(자리 at, 색의 로그 pc)에 외따로 있는 어두운 자리를 둘레 색으로 바꾼다. 같은 자리가 밝게 찍힌(lit) 다른 사진이
    있을 때만. 털 무늬는 어느 사진에서나 어둡고, 몸에 가려 생긴 그늘은 사진마다 다르다"""
    L = np.exp(pc) @ LUM
    d, i = nearest(at, at, 30)
    near = d < 0.075
    mid = percentile_of(np.where(near, L[i], np.inf), near.sum(1), 0.60)
    w_ = step(0.80, 0.55, (L / mid).astype(np.float32)) * (lit > 0.6 * mid)
    o = near & (L[i] > 0.7 * mid[:, None])
    t = fast.blend(pc, i, o.astype(pc.dtype)) / np.maximum(o.sum(1), 1)[:, None]
    w_ = w_ * (o.sum(1) >= 5)
    say("다리의 그늘 자리", int((w_ > 0.5).sum()), "/", len(at))
    return pc + w_[:, None] * (t - pc)


def speckled(job):
    """→ (달마시안의 점을 찍을지, 포인터의 잔점을 찍을지, 얼룩이 잘게 흩어져 큰 무늬로 모으면 안 되는 강아지인지).
    AI가 고른 품종만 믿지 않고 사진에 점이 보일 때만 찍는다. 흰 바탕에 큰 무늬가 있는 강아지(할리퀸 그레이트데인)도
    달마시안으로 읽힌다. 다른 품종과 점수가 비슷하거나 몸무게가 안 맞아 품종이 덜 확실하면, 점이 더 촘촘해야 한다.
    흐리게 찍으면 무늬와 점이 둘 다 뭉개져서, 찍거나 안 찍거나 둘 중 하나다"""
    breed = job.read["breeds"][0][0]
    if breed != "dalmatian" and breed not in FLECKED:
        return False, False, breed in SPOTTED
    sure = dict(zip(*mix(job.read["breeds"], job.weight_kg), strict=True)).get(breed, 0)
    wide, deep, least, most = (31, 0.45, 1.0, 3.0) if breed == "dalmatian" else (9, 0.12, 2.5, 5.0)
    seen = like_photo.dots(job.found, wide, deep)
    need = most - (most - least) * step(0.7, 0.95, sure)
    log.debug("%s %.2f: 사진의 점 %.1f, %.1f부터 찍음", breed, sure, seen, need)
    has = bool(seen > need)
    return has and breed == "dalmatian", has and breed != "dalmatian", has


def match_cells(C_, seen, root, G, w):
    """사진의 칸마다 몸의 어느 자리인지 짝을 찾는다. seen: look의 답, root, G, w: 털의 자리, 살의 방향, 부위
    → (자리까지 본 닮은 정도, 견준 자리마다 털의 번호, 얼굴이 찍힌 칸인지, 사진마다 칸 사이의 거리, 털마다의 부위,
    견준 자리마다의 부위, 자리로 더하는 점수, 털마다와 사진의 칸마다의 ZONES 비중)"""
    ph, *_, LIKE, Wn, PX, YX, _, S_ = seen
    S_ = S_.copy()
    rt = root.astype(np.float32)
    P_ = dict(zip(PARTS, w.T))
    hd = P_["skull"] + P_["muzzle"]
    ear = P_["ear"] > 0.5
    usual = known_dogs.usual(rt, w)
    ID = known_dogs.places(LIKE, usual, G, w)

    # 얼굴에 맞춘 카메라로 가슴과 앞다리도 비춰, 짝을 그 둘레에서 먼저 찾는다. 비슷하게 생긴 옆구리 색이 가슴에 섞이지 않게
    def see_chest(k):
        cc = C_.get(k)
        if cc is None or cc["sil"] > 0.12 or len(PX[k]) < 40:
            return
        c = np.flatnonzero(Wn == k)
        cam = np.array(cc["cam"])
        h, wd = ph[k][1].shape
        u, _ = proj(root[ID], cam, cc["f"], wd, h)
        R = Ro.from_rotvec(cam[:3]).as_matrix()
        v = nrm(-R.T @ cam[3:] - root[ID])
        face_ = proj(np.array([[0, -0.20, 0.33]]), cam, cc["f"], wd, h)[0][0]
        sz = cc["sz"]
        s = np.flatnonzero(
            ((v * G[ID]).sum(1) > 0.15)
            & (hd[ID] < 0.4)
            & (P_["ear"][ID] < 0.4)
            & (P_["tail"][ID] < 0.4)
            & (np.hypot(*(u - face_).T) < 5 * sz)
        )
        if len(s) < 40:
            return
        j = S_[np.ix_(s, c)].argmax(1)
        d = PX[k][j] - u[s]
        dl = np.median(d, 0)
        md_ = float(np.median(np.hypot(*(d - dl).T)) / sz)
        a = 0.09 * float(step(1.9, 0.9, np.float32(md_)))
        say(
            k,
            "가슴 짝: 비춘 자리와 어긋남",
            (dl / sz).round(2).tolist(),
            "흩어짐",
            round(md_, 2),
            "더한 점수",
            round(a, 3),
        )
        if a > 0:
            S_[np.ix_(s, c)] += a * nearness(u[s] + dl, PX[k], 0.55 * sz)

    # 얼굴이 찍힌 자리의 칸은 몸처럼 읽혀도 몸 색으로 쓰지 않는다. 검은 주둥이가 어깨에 얼룩으로 찍히지 않게
    ON = np.zeros(len(Wn))

    def see_face(k):
        """→ 칸 사이의 거리(px)"""
        c = Wn == k
        d = np.abs(PX[k][:, None] - PX[k][None]).max(-1)
        wide = float(np.median(np.where(d > 0, d, 1e9).min(1)))
        if k in C_ and C_[k]["sil"] < 0.12:
            h, wd = ph[k][1].shape
            u, _ = proj(root[(hd > 0.6) | ear], np.array(C_[k]["cam"]), C_[k]["f"], wd, h)
            ON[c] = cKDTree(u).query(PX[k], k=12)[0][:, -1] < 0.7 * wide
        return wide

    # 몸을 찍은 카메라를 찾아, 짝을 사진에서 그 부위가 있을 자리 둘레에서 먼저 찾는다. 왼다리와 오른다리, 등과 배가 섞이지 않게
    part = np.stack([P_["torso"], P_["neck"], P_["leg"], P_["paw"], hd, P_["ear"], P_["tail"]], 1)
    PM = part[ID].astype(np.float32)
    AT = np.zeros_like(S_)  # 색을 고를 때 자리로 더하는 점수

    def see_body(k):
        c = np.flatnonzero(Wn == k)
        if len(c) < 60:
            return
        mine = S_[:, c]
        j, sc_ = mine.argmax(0), mine.max(0)
        gp = PM[j]
        h, wd = ph[k][1].shape
        sz, f = 0.25 * np.sqrt(ph[k][1].sum()), 1.1 * max(h, wd)
        w_ = (
            np.clip((sc_ - 0.45) / 0.25, 0, 1) * (1 - 0.75 * gp[:, 4:6].sum(1)) * (1 - gp[:, 6] / 2)
        )
        cam, er = fit_body(root[ID[j]], PX[k], w_, sz, f, wd, h)
        if cam is None:
            return
        cp = -turn(cam[:3]).T @ cam[3:]
        u, _ = proj(root[ID], cam, f, wd, h)
        s = np.flatnonzero((nrm(cp - root[ID]) * G[ID]).sum(1) > 0.10)
        a = float(step(0.75, 0.50, np.float32(er)))
        say(
            k,
            "몸을 찍은 방향",
            round(float(np.degrees(np.arctan2(cp[0], -cp[1])))),
            "어긋남",
            round(er, 2),
            "자리를 믿는 정도",
            round(a, 2),
        )
        part_ = PM[s] @ gp.T
        near = 0.10 * nearness(u[s], PX[k], 0.40 * sz)
        S_[np.ix_(s, c)] += a * near * part_
        # 몸통의 큰 무늬는 특징이 어디나 비슷해, 색을 고를 때 자리를 더 믿어야 모양이 남는다.
        # 꼬리는 사진마다 들고 내린 정도가 다르고, 목은 앞에 온 귀와 턱에 가려서 뺀다
        # 얼굴에 가린 칸이나 특징이 안 닮은 칸(목줄, 겹친 다리)은 자리가 맞아도 덜 믿는다
        clear = (1 - ON[c]) * step(0.50, 0.70, sc_.astype(np.float32))
        near = 0.22 * nearness(u[s], PX[k], 0.25 * sz) - near
        AT[np.ix_(s, c)] = a * near * part_ * PM[s][:, [0, 2, 3]].sum(1, keepdims=True) * clear

    def one(k):
        check()
        see_chest(k)
        wide = see_face(k)
        check()
        see_body(k)
        return wide

    pz = dict(zip(ph, shape.each(one, ph)))  # 사진마다 제 칸(열)만 고치므로 같이 해도 된다
    # 털과 사진의 칸이 온몸 11곳 가운데 어디인지
    ZH = like_photo.zones(usual, G[:, 2], w)
    ZP = like_photo.photo_zones(ZH[ID], S_, Wn, YX)
    return S_, ID, ON, pz, part, PM, AT, ZH, ZP


def paint(job, V, C_, B, b, fur, seen, match, light, ratios, aside):
    """b(Bin)의 털과 살을 사진 색으로 칠해 dog.bin으로 돌려준다. fur: 털을 심을 때 잰 값들. seen: look의 답.
    match: match_cells에서 C_와 seen을 뺀 것. light: 그늘까지 넣은 Bin을 주는 함수. ratios: 그 Bin으로 다리 길이와 머리 크기를 재는 함수.
    aside: 오래 걸리는 일을 옆에 맡기는 함수(later.Aside). 답이 필요한 차례대로 맡긴다"""
    root, pos, col0, _ = b.strands()
    sp, sn, _ = b.skin()
    rt = root.astype(np.float32)
    q = fold(rt)
    G, w = fur["nor"][: len(rt)], fur["w"][: len(rt)]  # 살의 방향, 부위
    P_ = dict(zip(PARTS, w.T))
    hd = P_["skull"] + P_["muzzle"]
    head = hd > 0.5
    ear = P_["ear"] > 0.5
    ph, EX, TG, IN, calm, EDGE, bp, tips, greens, _, Wn, PX, YX, C, _ = seen
    cells = aside(match, root, G, w)

    def around_cells():
        """털마다 가까운 칸 32개(왼쪽과 오른쪽을 서로 비춘 것까지)"""
        at = cells()[1]
        R, N = root[at], G[at]
        X = np.r_[np.c_[R, N * 0.014], np.c_[R * [-1, 1, 1], N * [-1, 1, 1] * 0.014]]
        return nearest(X, np.c_[root, G * 0.014], 32)

    lighted = aside(light)  # 가장 오래 걸려서, cells를 기다리는 일보다 먼저 맡긴다
    close_cells = aside(around_cells)
    close_hairs = aside(lambda: nearest(np.c_[root, G * 0.006], np.c_[root, G * 0.006], 24))
    where = aside(lambda: Ctx(B, rt, G))
    close_all = aside(like_photo.neighbors, root, G)
    close_face = aside(same_place.neighbors, root, G, head | ear)
    close_skin = aside(lambda: (*nearest(root, sp, 6), weights(sp.astype(np.float32))))
    ear_color = aside(head_shape.ear_color, job, C_) if B.kind == "drop" else None

    def only(who, measure):
        """who인 털만 잰다. 나머지는 0"""
        v = np.zeros(len(rt), np.float32)
        v[who] = measure(Ctx(B, rt[who], G[who]))
        return v

    SM = V["coat"]["type"] == "smooth"
    WQ, CR = tone(job)
    # 턱에 쓸 흰 털이 있는 정도. 시바견이나 슈나우저처럼 몸에 흰 털이 없어도 턱이 희기도 한 털은 본 대로 둔다
    WJ = WQ if V["coat"]["type"] in ("long", "wavy", "curly") else 0.0
    raw = C.copy()  # 고치기 전의 사진 색. 다 칠한 뒤 이 색에 맞춘다
    # 고개: 사진에서 얼굴을 얼마나 내려다보고 찍었는지. 서 있는 3D도 고개를 그만큼 숙여(들어), 화면에서 처음 보는 얼굴이 사진 속 얼굴과 같게 한다
    el = []
    for k, c in C_.items():
        if len(job.read["photos"][k]["pt"]["eyes"] or []) < 2:
            continue
        R = Ro.from_rotvec(c["cam"][:3]).as_matrix()
        v = nrm(-R.T @ np.array(c["cam"][3:]) - np.array([0, -0.20, 0.33]))
        e_ = float(np.degrees(np.arcsin(v[2])))
        az_ = abs(np.degrees(np.arctan2(v[0], -v[1])))
        if az_ < 50:
            el.append((e_, np.exp(-(((e_ - 8) / 30) ** 2)) * c["sz"]))
    b.h["breed"]["nod"] = (
        round(
            float(
                np.clip(
                    0.5 * (np.average([e for e, _ in el], weights=[w for _, w in el]) - 9), -5, 8
                )
            ),
            1,
        )
        if el
        else 0.0
    )
    b.head()
    say("고개", b.h["breed"]["nod"], [round(e) for e, _ in el])
    maybe = job.read["breeds"][0][0] in BLUE_EYED

    def pale(k, at):
        """작게 찍힌 하늘색 눈인지: 동공과 눈 테에 섞여 AI에게도 어두운 눈으로 보이지만, 동공보다 몇 배 밝은 푸르스름한 띠가 있다"""
        c = C_[k]
        h, wd = ph[k][1].shape
        z = proj(np.array([B.EYE]), np.array(c["cam"]), c["f"], wd, h)[1][0]
        r = B.EYE_R * c["f"] / z * 0.62
        q = spot(ph[k][0], at, r) * EX[k] / TG[k]
        if not maybe or r < 2.6 or len(q) < 16:
            return False
        l = q @ LUM
        low, a, b_ = np.percentile(l, [12, 68, 95])
        t = np.median(q[(l >= a) & (l <= b_)], 0)
        return bool(t[2] > 0.80 * t[0] and t @ LUM > max(0.035, 4.5 * (low + 1e-3)))

    def side_of(k, at):
        """사진 k의 at에 있는 눈이 3D의 어느 쪽 눈인지(-1, 1). 너무 멀면 None"""
        if k not in C_:
            return None
        h, wd = ph[k][1].shape
        two = B.EYE * np.array([[-1, 1, 1], [1, 1, 1]])
        q = proj(two, np.array(C_[k]["cam"]), C_[k]["f"], wd, h)[0]
        d = np.hypot(*(q - at).T)
        return (-1, 1)[int(d.argmin())] if d.min() < 0.45 * np.hypot(*(q[1] - q[0])) else None

    many = dict(zip(*mix(job.read["breeds"], job.weight_kg)))
    iris, why = eyes.irises(job, many, side_of, lambda k: EX[k] / TG[k], pale)
    say("눈동자", why)
    say({s: (blue, (ENC(a) * 255).astype(int).tolist()) for s, (blue, a) in iris.items()})
    v = b.arr("EyeP").reshape(-1, 3)
    v = np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1)
    side = np.where(v[:, 0] < 0, -1, 1)
    mm = np.stack([side, side * 0 + 1, side * 0 + 1], 1)
    an = np.degrees(np.arccos(np.clip(((v - B.EYE * mm) * (B.LOOK * mm)).sum(1) / B.EYE_R, -1, 1)))
    ec = b.arr("EyeC").reshape(-1, 3).copy()
    PALE = False
    for s in (-1, 1):
        blue, t = iris.get(s, (False, eyes.DARK))
        PALE = PALE or blue
        # 밝은 눈일수록 동공이 작게 보인다
        l_ = np.float32(t @ LUM)
        pu = (
            20 if blue else 34 - 12 * float(step(0.02, 0.12, l_)) - 3 * float(step(0.126, 0.18, l_))
        )
        w_ = step(54, 50, an) * step(pu, pu + 3, an) * (side == s)
        edge = 0.42 + 0.58 * step(50, 41, an)  # 눈동자의 테두리는 어둡다
        ec += (t * edge[:, None] - ec) * w_[:, None]
    # 윗눈꺼풀과 속눈썹의 그늘이 눈 위쪽에 진다
    high = (v[:, 2] - B.EYE[2]) / (B.EYE_R * 0.8)
    ec *= (1 - 0.72 * step(0.05, 0.85, high.astype(np.float32)))[:, None]
    b.put("EyeC", ec.astype(np.float32))
    # 코 색: 검은 코는 그대로 두고, 갈색이나 분홍 코만 사진 색으로
    NT = []
    for k, c in C_.items():
        p = job.read["photos"][k]["pt"]["nose"]
        if not p:
            continue
        h, wd = ph[k][1].shape
        z = proj(np.array([B.NOSE]), np.array(c["cam"]), c["f"], wd, h)[1][0]
        r = 0.0138 * B.NOSE_S[0] * c["f"] / z
        qn = spot(ph[k][0], p, r * 0.62) * EX[k] / TG[k]
        if r > 4:
            L_ = qn @ LUM
            a, b_ = np.percentile(L_, [20, 58])
            t = np.median(qn[(L_ >= a) & (L_ <= b_)], 0)
            much = float(
                step(6.0, 4.0, np.float32(t[0] / max(t[1], 1e-4)))
            )  # 새빨간 코는 없다. 코앞의 장난감이다
            NT.append(np.r_[t, r * (0.1 + float(step(0.008, 0.035, np.float32(t @ LUM)))) * much])
    if sum(v[3] for v in NT) > 0:
        I = np.array(NT)
        a = np.exp(np.average(np.log(I[:, :3] + 1e-3), axis=0, weights=I[:, 3]))
        say("코", (ENC(a) * 255).astype(int).tolist())
        l_ = float(a @ LUM)
        # 분홍 코는 붉은 기가 옅은 대신, 까만 코가 그만큼 밝게 찍히는 일이 없다
        r_ = np.interp(l_, (0.03, 0.15), (1.55, 1.20))
        w_ = float(
            step(r_, r_ + 0.75 - 0.20 * step(0.03, 0.15, np.float32(l_)), np.float32(a[0] / a[2]))
            * step(0.010, 0.026, np.float32(l_))
        )
        if w_ > 0:
            top_ = 0.045 + min(0.30 * max(l_ - 0.06, 0), 0.05)
            c_ = np.array([0.0110, 0.0086, 0.0091]) * (1 - w_) + a * min(1.0, top_ / l_) * w_
            b.h["breed"]["nose"] = "#%02x%02x%02x" % tuple((ENC(c_) * 255).round().astype(int))
            b.head()
    BM = 0.0
    chins = []
    placed = []  # 사진마다 털이 비친 자리의 색과, 그 자리가 잘 보이는 정도. 다 칠한 뒤 다시 견준다
    TO = {}
    # 온몸이 한 가지 색인 강아지는 무늬가 없어서, 사진 여러 장을 섞는 쪽이 한 장의 그늘에 덜 끌려간다
    solo = float(step(0.60, 0.95, np.float32(job.read["one"])))
    OP = {}
    JZ = None
    FQ = {}
    face_light = {}  # 사진마다 얼굴의 밝기
    UU, UB = {}, {}  # 사진마다 귀의 털과 목도리 털이 비친 자리
    under = []
    GC = G.copy()
    sl = np.linalg.norm(pos[:, -1] - root, axis=1)
    be = (
        (P_["muzzle"] > 0.3) & (q[:, 2] < B.NOSE[2] - 0.004) & (sl > 0.013)
    )  # 길게 늘어진 수염은 뿌리의 살이 아니라 수염 뭉치의 겉이 카메라를 본다
    GC[be] = nrm(
        (pos[be, 5] - np.array([0, B.NOSE[1] + 0.034, 0])) * V_(1, 1, 0)
        + V_(0, 0, 1e-4)
        + G[be] * 0.004
    )
    # 1. 얼굴: 사진을 찍은 각도로 비추기
    occ = np.concatenate([pos[:, 3], pos[:, 6], sp])
    P = pos[:, 5]
    around = step(
        0.190, 0.130, np.linalg.norm(P - np.array([0, -0.195, 0.325]), axis=1).astype(np.float32)
    )  # 얼굴에서 가까운 정도
    collar = np.flatnonzero((around > 0) & (hd < 0.95) & (P_["ear"] < 0.95))
    de = eye_gap(q)
    dn = np.linalg.norm((q - B.NOSE) * V_(1, 0.8, 1), axis=1)
    out = {}

    def view(k):
        """사진 k에 털을 비춘다 → (카메라의 자리, 털마다 사진 속 자리와 거리, 보이는지, 카메라를 보는 정도, 가림을 재는 칸의 크기와 칸마다 가장 가까운 거리, 조금 흐린 사진)"""
        check()
        c, m = C_[k], ph[k][1]
        h, wd = m.shape
        cam, f = np.array(c["cam"]), c["f"]
        R = Ro.from_rotvec(cam[:3]).as_matrix()
        cp = -R.T @ cam[3:]
        u, z = proj(P, cam, f, wd, h)
        uo, zo = proj(occ, cam, f, wd, h)
        qz = max(1, int(round(0.0022 * f / np.median(z))))
        W_, H_ = wd // qz + 2, h // qz + 2
        zb = np.full(W_ * H_, 9.0)
        i = (uo // qz).astype(int)
        ok = ((i >= 0) & (i < [W_, H_])).all(1) & (zo > 0.01)
        np.minimum.at(zb, i[ok, 1] * W_ + i[ok, 0], zo[ok])
        zb = nd.minimum_filter(zb.reshape(H_, W_), 3)
        j = np.round(u).astype(int)
        ins = ((j >= 2) & (j < [wd - 2, h - 2])).all(1)
        j = np.where(ins[:, None], j, 0)
        vis = ins & (z < zb[(j[:, 1] // qz), (j[:, 0] // qz)] + 0.007)
        vis = vis & (EDGE[k][j[:, 1], j[:, 0]] > max(2, 0.0050 * f / np.median(z)))
        v = nrm(cp - P)
        cos = (v * GC).sum(1)
        s_ = max(1, 2 * 0.0009 * f / np.median(z) / 2)
        bl = blurred(ph[k][0], m, EX[k], TG[k], s_)
        return cp, u, z, vis, cos, qz, zb, bl, bl[j[:, 1], j[:, 0]]

    # 긴 털이 흩날리는 강아지(요크셔테리어)는 얼굴이 맞아도 윤곽은 어긋난다. 그 사진을 버리면 어둡게 찍힌 옆얼굴로 칠하게 된다
    loose = V["coat"]["type"] in ("long", "wavy", "wire")
    eyes_in = lambda k: len(job.read["photos"][k]["pt"]["eyes"])
    off = {
        k: min(c["sil"], 0.08) if loose and c["sil"] < 0.35 and eyes_in(k) == 2 else c["sil"]
        for k, c in C_.items()
    }
    fits = [k for k in C_ if off[k] <= 0.20]
    viewed = dict(zip(fits, shape.each(view, fits)))
    for k, c in C_.items():
        check()
        if k not in viewed:
            say(k, "윤곽이 안 맞아 안 씀", c["sil"])
            continue
        h, wd = ph[k][1].shape
        cam, f = np.array(c["cam"]), c["f"]
        cp, u, z, vis, cos, qz, zb, bl, col = viewed[k]
        vv = vis * np.clip((cos - 0.02) / 0.45, 0, 1)
        pink = (
            (col[:, 0] > 1.42 * col[:, 1])
            & (col[:, 2] > 0.70 * col[:, 1])
            & (P_["ear"] < 0.4)
            & (q[:, 1] < -0.215)
            & (q[:, 2] < B.NOSE[2] - 0.004)
        )
        jaw = hd > 0.5
        jaw &= (q[:, 1] < B.NOSE[1] + 0.085) & (q[:, 2] < B.MOUTH[0][2] + 0.0085)
        if (
            B.P["lam"] > 0.5
        ):  # 입이 코 바로 밑에서 갈라지는 견종은 그 아래가 거의 다 처진 윗입술이다
            jaw &= rig_jaw(B, q)
        red = (col[:, 0] > 1.55 * col[:, 1]) & (col[:, 2] > 0.62 * col[:, 1]) & jaw & (vv > 0.1)
        op = red.sum() / max((jaw & (vv > 0.1)).sum(), 1)
        vv = vv * ~pink
        vv = vv * np.where(jaw, 1 - float(step(0.03, 0.10, np.float32(op))), 1)
        OP[k] = float(op)
        JZ = jaw
        say(k, "혀", round(float(op), 2))
        az = np.degrees(np.arctan2(cp[0], -0.20 - cp[1]))
        if op > 0.15 and abs(az) > 40 and any(o["sil"] < c["sil"] for o in C_.values()):
            # 벌어진 턱과 그늘이 볼에 찍힌다
            say(k, "입을 크게 벌린 옆모습이라 다른 사진의 얼굴을 씀")
            continue
        L = col @ LUM
        pt_ = job.read["photos"][k]["pt"]
        clear = vis * np.clip((cos - 0.20) / 0.35, 0, 1) * ~pink * np.exp(-off[k] / 0.10)
        clear *= np.where(jaw, 1 - float(step(0.02, 0.06, np.float32(op))), 1)
        clear *= step(B.EYE_R + 0.002, B.EYE_R + 0.005, de) * step(0.015, 0.019, dn)
        for e_, r_ in [(pt_["nose"], 0.0165 * B.NOSE_S[0])] + [
            (e, B.EYE_R * 1.25) for e in pt_["eyes"]
        ]:
            if e_:
                clear *= np.hypot(*(u - np.array(e_[:2])).T) > r_ * f / np.median(z)
        # 선 귀의 뒤에는 몸이 아니라 배경이 있어서, 끝만 조금 덜어 낸다
        edge = (0.05, 0.30) if B.EAR_UP else (0.15, 0.55)
        core = ear_core(u, ear, 0.003 * f / np.median(z), edge)
        clear, vv = clear * core, vv * core
        placed.append((col, clear, cos))
        zk = np.median(
            z
        )  # 사진 속 코와 눈에 걸린 털은 색을 가져오지 않는다. 조금만 어긋나도 검은 점이 볼에 찍힌다
        for e_, r_, d_ in [
            (pt_["nose"], 0.0150 * B.NOSE_S[0] * 1.15, dn - 0.0125 * B.NOSE_S[0] * 1.1)
        ] + [(e, B.EYE_R * 1.12, de - B.EYE_R) for e in pt_["eyes"]]:
            if (
                e_ and r_ < B.EYE_R * 1.2
            ):  # 사진 속 눈이 3D 눈보다 크면 검은 눈 테가 이마나 볼에 찍힌다. 눈 바로 둘레가 그 바깥보다 훨씬 어두우면 가져오지 않는다
                e_r = np.hypot(*(u - np.array(e_[:2])).T) * zk / f / r_
                o_ = (vv > 0.1) & (e_r > 1.75) & (e_r < 2.6) & (hd > 0.5)
                if o_.sum() > 40:
                    vv = vv * (
                        1
                        - (not PALE)  # 옅은 눈은 둘레의 검은 테까지 있어야 그 눈으로 보인다
                        * step(0.62, 0.42, (L / max(np.median(L[o_]), 1e-3)).astype(np.float32))
                        * step(1.75, 1.5, e_r.astype(np.float32))
                        * (d_ > 0.0005)
                    )
            elif e_:  # 코도 같다. 사진 속 코가 3D 코보다 위아래로 길면 콧등에 회색 자국이 찍힌다
                e_r = np.hypot(*(u - np.array(e_[:2])).T) * zk / f / r_
                o_ = (vv > 0.1) & (e_r > 1.9) & (e_r < 2.9) & (P_["muzzle"] > 0.3)
                dk_ = L / max(np.median(L[o_]), 1e-3) if o_.sum() > 40 else np.ones(len(L))
                un = (
                    (vv > 0.05)
                    & (e_r > 1.35)
                    & (e_r < 1.85)
                    & (P_["muzzle"] > 0.3)
                    & (u[:, 1] > e_[1])
                )
                if un.sum() > 30:
                    chins.append(float((dk_[un] < 0.5).mean()))
                # 코 밑까지 넓게 검으면 원래 검은 주둥이다. 밝게 찍힌 사진이 하나라도 있으면 그늘이다
                BM = min(chins, default=0.0) * (1 - solo) + max(chins, default=0.0) * solo
                if o_.sum() > 40:
                    nr_ = 1 - step(0.62, 0.42, dk_.astype(np.float32)) * step(
                        2.0, 1.7, e_r.astype(np.float32)
                    ) * (d_ > 0.0005) * float(step(0.88, 0.68, np.float32(BM)))
                    vv = vv * nr_
                    say(k, "검은 주둥이", round(BM, 2))
                    say(
                        k,
                        "코 둘레",
                        round(float(1 - nr_[(vv > 0.05) | (nr_ < 0.5)].mean()), 3),
                        int((nr_ < 0.5).sum()),
                    )
            if e_:
                vv = vv * np.where(
                    d_ > 0.0035,
                    step(0.92, 1.12, np.hypot(*(u - np.array(e_[:2])).T) * zk / f / r_),
                    1,
                )
        vv = (
            vv
            * step(B.EYE_R + 0.0006, B.EYE_R + 0.0024, de)
            * step(0.0125 * B.NOSE_S[0] * 1.1, 0.0125 * B.NOSE_S[0] * 1.1 + 0.003, dn)
        )
        s = head & (vv > 0.05)
        if s.sum() < 300:
            continue
        X = sh(G[s])
        y = np.log(np.maximum(L[s], 1e-3))
        ww = vv[s].copy()
        lam = (
            np.diag([0] + [0.10 * s.sum()] * 3 + [0.20 * s.sum()] * 5) * 0.30
        )  # 무늬를 빛으로 오해하지 않게 완만한 빛만 뺀다
        for _ in range(12):
            a = np.linalg.solve(X.T @ (X * ww[:, None]) + lam, X.T @ (y * ww))
            r = y - X @ a
            sg = max(np.median(np.abs(r)) * 1.5, 0.08)
            ww = vv[s] * np.where(r < 0, 1 / (1 + (r / sg) ** 2), 1 / (1 + (r / sg / 2) ** 2))
        fl = X @ a
        lo, hi = np.percentile(fl, [1, 99])
        rb = np.log((col[s, 0] + 4e-3) / (col[s, 2] + 4e-3))
        pt = abs(
            np.average(
                (fl - np.average(fl, weights=ww)) * (rb - np.average(rb, weights=ww)), weights=ww
            )
        ) / max(np.sqrt(np.average((fl - np.average(fl, weights=ww)) ** 2, weights=ww)), 1e-3)
        cr_ = float(np.subtract(*np.percentile(y, [92, 8])))
        lm_ = 0.10 + 0.50 * float(
            step(0.26, 0.08, np.float32(pt)) * step(2.3, 1.4, np.float32(cr_))
        )
        lo, hi = (
            max(lo, a[0] - lm_),
            min(hi, a[0] + lm_),
        )  # 밝기가 색과 같이 바뀌면(검은 이마와 황갈색 주둥이) 빛이 아니라 무늬다
        shd = np.exp(np.clip(sh(G) @ a, lo, hi) - np.percentile((X @ a).clip(lo, hi), 70))
        alb = col / shd[:, None]
        gz = (hd > 0.5) & (vv > 0.02) & (cos < 0.45)
        gd_ = (
            (hd > 0.5) & (vv > 0.4) & (cos > 0.5)
        )  # 비스듬히 스친 정수리나 볼 끝이 역광에 하얗게 뜬 것: 바로 보이는 이웃 털보다 훨씬 밝으면 이웃 밝기로 누른다
        if gz.sum() > 30 and gd_.sum() > 200:
            d, i = cKDTree(q[gd_]).query(q[gz], k=40, workers=CORES)
            nb = np.median(alb[gd_][i], 1)
            r_ = (alb[gz] @ LUM + 2e-3) / (nb @ LUM + 2e-3)
            br_ = float(
                step(0.6, 0.2, np.float32(job.read["neutral"]))
                * step(0.6, 0.8, np.float32(job.read["one"]))
                * step(0.42, 0.25, np.float32(job.read["shade"]))
            )
            w_ = (
                step(1.25 - 0.15 * br_, 1.9 - 0.45 * br_, r_.astype(np.float32))
                * np.maximum(
                    step(0.040, 0.022, d[:, 0].astype(np.float32)),
                    step(0.080, 0.045, d[:, 0].astype(np.float32))
                    * step(0.2, 0.6, G[gz, 2])
                    * max(
                        float(step(0.6, 0.3, np.float32(job.read["neutral"]))),
                        float(step(0.80, 0.92, np.float32(job.read["one"])))
                        * float(step(0.60, 0.40, np.float32(job.read["shade"]))),
                    ),
                )
            )[:, None]
            alb[gz] = alb[gz] * (1 - w_) + nb * 1.12 * w_
            say(k, "역광 누름", round(float(w_.mean()), 2))
        TO[k] = cos
        UU[k] = u[P_["ear"] > 0.4].astype(np.float32)
        UB[k] = u[collar].astype(np.float32)
        FQ[k] = float(np.clip(f / np.median(z) / 900, 0.15, 1.2)) * float(np.exp(-off[k] / 0.06))
        out[k] = (alb, vv, L)
        if (vv > 0.2).sum() > 200:
            face_light[k] = float(np.median((alb @ LUM)[vv > 0.2]))
        # 볼 아래와 턱 밑은 볼에 가려 사진에 안 보인다. 사진에서 볼 바로 아래로 보이는 목 털이 얼굴의 흰 털만큼 밝은지 적어 둔다(0 = 얼굴의 가장 검은 털, 1 = 가장 흰 털)
        lw = np.flatnonzero((hd > 0.3) & (P_["ear"] < 0.3) & (q[:, 2] < B.NOSE[2]) & (vv < 0.02))
        dark_, top_ = np.log(np.percentile(L[s], [10, 95]) + 2e-3)
        for d in (0.020, 0.035, 0.050):
            u_, z_ = proj(P[lw] - [0, 0, d], cam, f, wd, h)
            j = np.round(u_).astype(int)
            o = ((j >= 2) & (j < [wd - 2, h - 2])).all(1)
            j = np.where(o[:, None], j, 0)
            o &= z_ < zb[(j[:, 1] // qz), (j[:, 0] // qz)]
            o &= EDGE[k][j[:, 1], j[:, 0]] > max(2, 0.0050 * f / np.median(z))
            t_ = np.log((bl[j[:, 1], j[:, 0]] @ LUM)[o] + 2e-3)
            under.append(np.c_[q[lw[o]], ((t_ - dark_) / max(top_ - dark_, 1.0)).clip(0, 1)])
        say(
            k,
            "얼굴 털",
            int(s.sum()),
            "빛 차이",
            round(float(np.exp(hi - lo)), 2),
            "무늬",
            round(float(pt), 2),
            "밝기 폭",
            round(cr_, 2),
            "색",
            (ENC(np.median(alb[s], 0)) * 255).astype(int).tolist(),
        )
    for (
        k,
        v,
    ) in face_light.items():  # 창을 등지고 까맣게 찍힌 얼굴은 밝게 찍힌 사진이 있으면 믿지 않는다
        FQ[k] *= float(np.clip(3 * v / max(face_light.values()), 0.3, 1))
    for k in out:
        out[k] = (
            out[k][0],
            out[k][1] * FQ[k] / max(FQ.values()),
            out[k][2],
        )  # 사진끼리만 견준다. 얼굴이 작게 찍힌 사진 한 장뿐이어도 그 사진을 그대로 쓴다
    check()
    ks = list(out)
    n = len(ks)
    HW = np.zeros(len(P))
    H2 = 0.0
    HF = np.zeros(len(P))
    alb = np.zeros((len(P), 3))
    SEEN = np.zeros(len(P))
    gain = {}
    if n > 1:
        # 어둡게 찍힌 갈색 털은 실제보다 붉게 나온다. 사진마다의 갈색을 가장 환하게 찍힌 사진의 갈색에 맞춘다
        for k, a_ in same_brown(
            {k: out[k][0] for k in ks}, {k: head & (out[k][1] > 0.2) for k in ks}
        ):
            out[k] = (a_, *out[k][1:])
    if n:
        # 사진끼리 색을 맞출 때는 얼굴이 더 잘 보이는 사진의 색을 따른다
        big = np.array([(out[k][1][head] ** 4).sum() for k in ks]) + 1e-6
        rows, rhs = [big / big.sum()], [np.zeros(3)]
        for i in range(n):
            for j in range(i + 1, n):
                o = head & (np.minimum(out[ks[i]][1], out[ks[j]][1]) > 0.12)
                if o.sum() > 150:
                    d = np.median(
                        np.log(out[ks[i]][0][o] + 2e-3) - np.log(out[ks[j]][0][o] + 2e-3), 0
                    )
                    r = np.zeros(n)
                    r[i] = 1
                    r[j] = -1
                    rows.append(r)
                    rhs.append(-d)
        g = np.clip(np.linalg.lstsq(np.array(rows), np.array(rhs), rcond=None)[0], -0.7, 0.7)
        lead = int(big.argmax())
        rest = 0.08 + 0.92 * solo
        say("얼굴 기준 사진", ks[lead], {k: round(float(x)) for k, x in zip(ks, big)})
        # 사진 여러 장을 반반 섞으면 조금씩 어긋나 눈썹 무늬와 이마 줄이 뭉개진다. 가장 잘 보이는 한 장을 쓰고, 거기 안 보이는 곳만 다른 사진으로 채운다
        score = [out[k][1] * (1.0 if i == lead else rest**0.25) for i, k in enumerate(ks)]
        share = [s_**4 for s_ in score]
        if n > 1 and solo < 1:
            lit = np.stack([(np.exp(g[i]) * out[k][0]) @ LUM for i, k in enumerate(ks)])
            sight = np.stack([out[k][1] for k in ks])
            for i, w_ in enumerate(grazed(lit, sight, np.stack([TO[k] for k in ks]), rt, head)):
                k = ks[i]
                say(k, "비스듬히 스친 자리 뺌", round(float(w_[head].mean()), 3))
                out[k] = (out[k][0], out[k][1] * (1 - w_), out[k][2])
                score[i] = score[i] * (1 - w_)
            share = [s_**4 for s_ in score]
            share = [a_ * solo + b_ * (1 - solo) for a_, b_ in zip(share, one_photo(score, rt, G))]
        for i, k in enumerate(ks):
            ww = share[i]
            alb += np.exp(g[i]) * out[k][0] * ww[:, None]
            HW += ww
            gain[k] = g[i]
            SEEN += out[k][2] * ww
            H2 = H2 + out[k][1] ** 2
        alb /= np.maximum(HW, 1e-9)[:, None]
        # 정면에서는 코 밑과 콧등 옆에 그늘이 진다. 색기 없이 어두운 자리가 다른 사진에서 밝으면 무늬가 아니라 그늘이다
        for i, k in enumerate(ks if n > 1 else []):
            a_ = np.exp(g[i]) * out[k][0]
            grey = step(0.45, 0.70, (alb[:, 2] / np.maximum(alb[:, 0], 1e-3)).astype(np.float32))
            grey *= step(0.55, 0.75, (a_[:, 2] / np.maximum(a_[:, 0], 1e-3)).astype(np.float32))
            w_ = (
                grey
                * step(0.10, 0.30, out[k][1].astype(np.float32))
                * step(0.80, 0.50, ((alb @ LUM + 2e-3) / (a_ @ LUM + 2e-3)).astype(np.float32))
                * (P_["muzzle"] > 0.3)
                * (1 - solo)
            )[:, None]
            say(k, "밝은 주둥이", round(float(w_[P_["muzzle"] > 0.6].mean()), 3))
            alb = alb * (1 - w_) + a_ * w_
        SEEN /= np.maximum(HW, 1e-9)
        HW = H2
        SEEN[HW < 0.02] = 0
        ok = HW > 0.02
        s = ok & head
        # 흰 털이 넉넉한 강아지는 그 털로 흰색과 밝기를 맞춘다. 어두운 강아지는 사진 그대로 둔다
        A = alb[s]
        L = A @ LUM
        hi = L >= np.percentile(L, 82)
        hc = np.median(A[hi], 0)
        hl = hc @ LUM
        warm = hc[2] / hc[0]
        ref = lin(np.array([247, 240, 226]) / 255.0)
        wq = job.read["white"]
        k = float(
            step(-1.5, 0.5, np.float32(wq))
            * step(0.16, 0.42, np.float32(hl))
            * step(0.58, 0.75, np.float32(warm))
        )
        wb = (ref / ref.max()) / (hc / hc.max())
        alb = alb * np.clip(wb, 0.7, 1.5) ** (0.6 * k * (1 - 0.75 * CR))
        alb *= float(np.clip((ref @ LUM) * (0.96 - 0.10 * CR) / hl, 0.8, 2.0) ** k) * (
            1
            - (1 - min(1.0, (0.34 if SM else 0.42) / np.median(A @ LUM)))
            * (1 - float(step(-1.5, 0.5, np.float32(wq))))
        )
        say("밝은 털", (ENC(hc) * 255).astype(int).tolist(), "흰색 맞춤", round(k, 2))
        # 흑백·회색 강아지의 얼굴: 볼과 턱의 흰 털은 그늘에서 누런 회색으로 찍힌다. 색기를 빼고 가장 흰 털 쪽으로 밝힌다
        gw_ = float(
            step(0.70, 0.95, np.float32(job.read["neutral"])) * step(0.0, 1.2, np.float32(wq))
        )
        if gw_ > 0:
            La = alb @ LUM
            hw = np.percentile(La[s], 92)
            r_ = np.clip(La / hw, 1e-3, 1.0)
            w_ = gw_ * step(0.12, 0.38, r_.astype(np.float32))
            w_ = w_ * np.where(ear, step(0.80, 0.95, np.float32(job.read["one"])), 1)
            t_ = La[:, None] * (ref / (ref @ LUM)) * (r_ ** (-0.5 * w_))[:, None]
            alb = alb * (1 - w_)[:, None] + t_ * w_[:, None]
            say("얼굴 흰 털", round(float(w_[s].mean()), 2))
        alb[:, 1] = np.minimum(alb[:, 1], alb[:, 0] * 0.99)
        alb[:, 2] = np.minimum(alb[:, 2], alb[:, 1] * 0.97)
        okh = ok & (head | ear)
        T_ = cKDTree(np.c_[root, G * 0.004][okh])
        d, i = T_.query(np.c_[root, G * 0.004][okh], k=5, workers=CORES)
        alb[okh] = np.median(alb[okh][i], 1)
        mir = np.c_[root * [-1, 1, 1], G * [-1, 1, 1] * 0.004]
        # 6mm 안의 짝만 쓴다. 더 먼 자리는 거리만 멀다고(inf) 하고 번호는 0으로 둔다
        d, i = nearest(mir[okh], np.c_[root, G * 0.004], distance_upper_bound=0.0061)
        i[i == okh.sum()] = 0
        use = (~ok) & (head | ear) & (d < 0.0045)
        hole = np.flatnonzero(use)
        alb[use] = alb[okh][i[use]]
        HW[use] = 0.03
        ok = ok | use
        both = np.zeros(len(P), bool)
        both[okh] = (HW[okh] > 0.10) & (HW[okh][i[okh]] > 0.10)
        both &= head & (d < 0.006) & (de > B.EYE_R + 0.004) & (dn > 0.024)
        # 한 장뿐이면 먼 쪽 볼이 비스듬히 스친 것과 무늬를 가를 수 없다
        odd = lopsided(alb @ LUM, both, alb[okh][i] @ LUM) if len(C_) > 1 else 0.0
        say("좌우가 다른 얼굴", round(odd, 2), int(both.sum()))
        # 좌우가 다른 얼굴의 작은 빈틈(눈 밑)은 반대쪽이 아니라 바로 옆 털을 잇는다
        if odd > 0 and len(hole):
            e_, j_ = cKDTree(root[okh]).query(root[hole], k=24, workers=CORES)
            w_ = odd * step(0.050, 0.035, e_[:, 0].astype(np.float32))[:, None]
            alb[hole] = alb[hole] * (1 - w_) + np.median(alb[okh][j_], 1) * w_
        # 고개를 돌린 사진에서 먼 쪽 볼과 주둥이는 비스듬히 스쳐 보여 그늘이나 배경 색이 묻는다. 반대쪽이 잘 보이고 색이 크게 다르면 반대쪽을 따른다
        hm, am_ = HW[okh][i], alb[okh][i]
        w_ = (
            (ok & head & (d < 0.006))
            * step(0.95, 0.60, (HW / np.maximum(hm, 1e-3)).astype(np.float32))
            * step(0.30, 0.65, hm.astype(np.float32))
            * step(
                0.75,
                1.25,
                np.abs(np.log((am_ @ LUM + 4e-3) / (alb @ LUM + 4e-3))).astype(np.float32),
            )
            * (1 - odd * (HW > 0.02))  # 한쪽 볼만 갈색인 얼굴
        )
        alb = alb * (1 - w_[:, None]) + am_ * w_[:, None]
        say("반대쪽 따름", round(float(w_[head & ok].mean()), 3))
        # 흰 털이 한쪽만 누렇거나 푸르면 털 색이 아니라 조명이다. 밝기는 두고 색만 더 흰 쪽을 따른다
        La = alb @ LUM
        Lm_ = am_ @ LUM
        ta, tm = alb[:, 2] / np.maximum(alb[:, 0], 1e-3), am_[:, 2] / np.maximum(am_[:, 0], 1e-3)
        w_ = (
            (ok & head & (d < 0.006))
            * step(0.16, 0.34, La.astype(np.float32))
            * step(0.05, 0.16, (tm - ta).astype(np.float32))
            * step(0.50, 0.72, tm.astype(np.float32))
            * step(0.70, 0.35, np.abs(np.log((Lm_ + 4e-3) / (La + 4e-3))).astype(np.float32))
        )
        alb = alb * (1 - w_[:, None]) + am_ * (La / np.maximum(Lm_, 1e-3))[:, None] * w_[:, None]
        say("한쪽만 누런 흰 털", round(float(w_[head & ok].mean()), 3))
        near_ = HW > 0.02
        RF = (
            alb.copy(),
            (near_ * np.clip(HW / 0.06, 0, 1) * around)
            * (1 - hd)
            * (1 - P_["ear"])
            * (
                1
                - (max(OP[k] for k in ks) > 0.05)
                * step(0.045, 0.030, q[:, 0])
                * step(0.320, 0.308, pos[:, 5, 2].astype(np.float32))
            ),
        )  # 목도리 털: 얼굴 바로 뒤에 둘러선 털도 같은 각도로 비춰 읽는다. 입을 벌린 사진에서는 혀가 비친 목 앞을 뺀다
        mk = ok & (head | ear)
        # 바로 옆 털이 사진에 보이면 그 색을 잇는다. 얼굴과 귀에서 먼 털에는 쓰지 않는 값이라 재지 않는다
        by = np.flatnonzero(~mk & ((hd > 0.25) | (P_["ear"] > 1e-3) | (HW > 0)))
        d, i = nearest(q[mk], q[by], 12)
        ww = np.exp(-((d / (d[:, :1] + 0.002)) ** 2))
        alb[by] = (alb[mk][i] * ww[..., None]).sum(1) / ww.sum(1)[:, None]
        HF[by] = np.exp(-((d[:, 0] / 0.013) ** 2))

        if (
            out and min(OP[k] for k in ks) > 0.06
        ):  # 입을 다문 사진이 없으면 아래턱 털은 바로 위 입술 털 색을 잇는다
            sr = (
                ok
                & head
                & (q[:, 2] > B.MOUTH[0][2] + 0.011)
                & (q[:, 1] < B.NOSE[1] + 0.080)
                & (dn > 0.022)
            )
            if sr.sum() > 80:
                m3 = np.array([1, 1, 0.25])
                d, i = cKDTree(root[sr] * m3).query(root[JZ] * m3, k=110, workers=CORES)
                alb[JZ] = lip(alb[sr][i], q[JZ, 1] - B.NOSE[1], WJ)
                HW[JZ] = np.maximum(HW[JZ], 0.05)
        if (
            out and JZ.sum() > 30
        ):  # 밝은 입술 아래에서 턱만 아주 어두우면 턱이 아니라 그 뒤의 그늘이나 가슴이 비친 것이다
            sr = (
                ok
                & head
                & (q[:, 2] > B.MOUTH[0][2] + 0.011)
                & (q[:, 1] < B.NOSE[1] + 0.080)
                & (dn > 0.022)
            )
            if sr.sum() > 80:
                m3 = np.array([1, 1, 0.25])
                d, i = cKDTree(root[sr] * m3).query(root[JZ] * m3, k=110, workers=CORES)
                lt = lip(alb[sr][i], q[JZ, 1] - B.NOSE[1], WJ)
                w_ = (step(0.45, 0.25, (alb[JZ] @ LUM) / (lt @ LUM)) * step(0.10, 0.22, lt @ LUM))[
                    :, None
                ]
                alb[JZ] = alb[JZ] * (1 - w_) + lt * w_
                HW[JZ] = np.maximum(HW[JZ], 0.05)
                say("어두운 턱", round(float(w_.mean()), 2))
        if (
            out and JZ.sum() > 30
        ):  # 혀나 잇몸이 비쳐 분홍빛이 된 아래턱 털도 바로 위 입술 털 색으로 바꾼다
            sr = (
                ok
                & head
                & (q[:, 2] > B.MOUTH[0][2] + 0.011)
                & (q[:, 1] < B.NOSE[1] + 0.080)
                & (dn > 0.022)
            )
            rr = np.log(alb[:, 0] + 2e-3) - np.log(alb[:, 1] + 2e-3)
            if sr.sum() > 80:
                m3 = np.array([1, 1, 0.25])
                d, i = cKDTree(root[sr] * m3).query(root[JZ] * m3, k=110, workers=CORES)
                near_ = alb[sr][i]
                w_ = step(0.06, 0.16, rr[JZ] - np.median(rr[sr][i], 1))[:, None]
                alb[JZ] = alb[JZ] * (1 - w_) + lip(near_, q[JZ, 1] - B.NOSE[1], WJ) * w_
                HW[JZ] = np.maximum(HW[JZ], 0.05)
        if (
            out and JZ.sum() > 30 and min(OP[k] for k in ks) > 0.06
        ):  # 입을 벌려 턱이 안 보이면, 볼 아래쪽에 있는 더 밝고 옅은 털 색(시바견, 코기의 흰 턱)을 턱에도 잇는다. 턱이 검은 강아지는 그대로
            cd = (
                ok
                & head
                & ~JZ
                & (q[:, 2] < B.NOSE[2] + 0.012)
                & (q[:, 1] < B.NOSE[1] + 0.115)
                & (dn > 0.024)
                & (HW > 0.02)
            )
            Lc = alb @ LUM
            if cd.sum() > 200:
                hi = np.median(alb[cd & (Lc >= np.percentile(Lc[cd], 82))], 0)
                cj = np.median(alb[JZ], 0)
                w_ = 0.75 * float(
                    step(1.08, 1.30, np.float32((hi @ LUM) / (cj @ LUM)))
                    * step(1.0, 0.88, np.float32((hi[0] / hi[2]) / (cj[0] / cj[2])))
                    * step(0.35, 0.55, np.float32((cj @ LUM) / np.median(Lc[head])))
                )
                say(
                    "안 보인 턱",
                    (ENC(cj) * 255).astype(int).tolist(),
                    "→",
                    (ENC(hi) * 255).astype(int).tolist(),
                    round(w_, 2),
                )
                w_ = (w_ * step(0.030, 0.018, (q[:, 2] - B.MOUTH[0][2] + 0.016))[JZ])[:, None]
                alb[JZ] = alb[JZ] * (1 - w_) + hi * w_
        mz = (
            (P_["muzzle"] > 0.3)
            & (sl > 0.009)
            & (q[:, 2] < B.NOSE[2] - 0.002)
            & (q[:, 1] < B.NOSE[1] + 0.040)
        )
        md_ = mz & ((q[:, 0] < 0.013) | (dn < 0.022))
        la = (
            mz & (q[:, 0] > 0.012) & (dn > 0.024) & ok
        )  # 코 바로 아래 수염에 코나 혀의 색이 묻었으면 옆 수염 색으로
        if md_.sum() > 20 and la.sum() > 80:
            m3 = np.array([0.3, 1, 1])
            d, i = cKDTree(q[la] * m3).query(q[md_] * m3, k=30, workers=CORES)
            lt = not_white(lighter(alb[la][i]), alb[la][i], WJ)
            a_ = alb[md_]
            rr = np.log((a_[:, 0] + 2e-3) / (a_[:, 1] + 2e-3)) - np.log(
                (lt[:, 0] + 2e-3) / (lt[:, 1] + 2e-3)
            )
            w_ = np.maximum(step(0.60, 0.35, (a_ @ LUM) / (lt @ LUM)), step(0.08, 0.20, rr))[
                :, None
            ]
            alb[md_] = a_ * (1 - w_) + lt * w_
            HW[md_] = np.maximum(HW[md_], 0.05)
            say("코 밑 수염", round(float(w_.mean()), 2))
        if (
            out and min(OP[k] for k in ks) > 0.06
        ):  # 밝은 얼굴의 입꼬리 뒤에 남은 어두운 자국은 벌린 입의 그늘이다
            La = alb @ LUM
            mL = np.median(La[head])
            J2 = (
                head
                & (q[:, 1] < B.NOSE[1] + 0.135)
                & (q[:, 1] > B.NOSE[1] + 0.02)
                & (q[:, 2] < B.MOUTH[0][2] + 0.024)
                & (La < 0.5 * mL)
            )
            sa = alb[:, 0] / np.maximum(alb[:, 2], 1e-3)
            J2 |= (
                (mL > 0.45)
                & (WQ > 0)
                & head
                & (q[:, 1] < B.NOSE[1] + 0.10)
                & (q[:, 1] > B.NOSE[1] + 0.003)
                & (q[:, 2] < B.MOUTH[0][2] + 0.016)
                & (dn > 0.017)
                & (La < 0.80 * mL)
                & ((sa > 1.45 * np.median(sa[head])) | (WQ > 1.5))
            )
            gd = head & (La > 0.72 * mL) & (dn > 0.022) & (sa < 1.3 * np.median(sa[head]))
            mc = (
                head
                & (q[:, 1] < B.NOSE[1] + 0.135)
                & (q[:, 1] > B.NOSE[1] + 0.02)
                & (q[:, 2] < B.MOUTH[0][2] + 0.024)
            )
            if (
                (mL > 0.28 or mL > 0.10 and J2.sum() < 0.40 * mc.sum())
                and J2.sum() > 10
                and gd.sum() > 200
            ):
                d, i = cKDTree(root[gd]).query(root[J2], k=30, workers=CORES)
                alb[J2] = np.median(alb[gd][i], 1)
                say("입꼬리 자국", int(J2.sum()))
            if (
                WQ > 1.2 and mL > 0.40 and gd.sum() > 200
            ):  # 흰 강아지의 주둥이에 옅게 남은 입술 그늘
                mz = np.flatnonzero(
                    head
                    & (q[:, 1] < B.NOSE[1] + 0.075)
                    & (q[:, 2] < B.NOSE[2] - 0.001)
                    & (dn > 0.0150)
                    & (alb @ LUM < 0.86 * mL)
                )
                w_ = step(0.88, 0.66, (alb[mz] @ LUM) / mL)[:, None] * 0.85
                if len(mz) > 10:
                    d, i = cKDTree(root[gd]).query(root[mz], k=30, workers=CORES)
                    alb[mz] = alb[mz] * (1 - w_) + np.median(alb[gd][i], 1) * w_
                    say("주둥이 그늘", len(mz))
        if out:  # 흰 주둥이의 코 옆과 아래에 점처럼 남은 새까만 자국은 무늬가 아니라 입꼬리와 코의 그늘이다. 콧등의 점무늬는 그대로 둔다
            La = alb @ LUM
            mz = ok & head & (P_["muzzle"] > 0.3) & (q[:, 1] < B.NOSE[1] + 0.036) & (dn < 0.048)
            Lm = np.median(La[mz & (dn > 0.020)]) if (mz & (dn > 0.020)).sum() > 100 else 0
            dk = mz & (q[:, 2] < B.NOSE[2] + 0.004) & (La < 0.50 * Lm)
            gd = mz & (La > 0.72 * Lm)
            if BM < 0.75 and Lm > 0.28 and 5 < dk.sum() < 0.22 * mz.sum() and gd.sum() > 200:
                d, i = cKDTree(root[gd]).query(root[dk], k=40, workers=CORES)
                w_ = step(0.50, 0.38, (La[dk] / Lm).astype(np.float32))[:, None]
                alb[dk] = alb[dk] * (1 - w_) + np.median(alb[gd][i], 1) * w_
                say("주둥이 검은 점", int(dk.sum()), round(float(dk.sum() / mz.sum()), 2))
        say("얼굴 덮인 비율", round(float(ok[head].mean()), 2))
    # 2. 사진의 칸마다 몸의 어느 자리인지 짝 찾기(match_cells)
    S_, ID, ON, pz, part, PM, AT, ZH, ZP = cells()
    bk = fast.best(S_)  # 사진의 칸마다 가장 닮은 자리
    # 3. 몸 색

    def face_ratio(k, c):
        """칸마다 얼굴에 칠한 색이 사진 색의 몇 배인지(log). 얼굴이 안 보이면 None"""
        if not n:
            return None
        if k in C_ and C_[k]["sil"] < 0.12:  # 얼굴에 맞춘 카메라로 비춰 같은 자리를 바로 찾는다
            cam = np.array(C_[k]["cam"])
            v = nrm(-Ro.from_rotvec(cam[:3]).as_matrix().T @ cam[3:] - root)
            s = np.flatnonzero((hd > 0.6) & (HW > 0.03) & ((v * G).sum(1) > 0.3))
            if len(s) > 200:
                h, wd = ph[k][1].shape
                d, i = cKDTree(proj(root[s], cam, C_[k]["f"], wd, h)[0]).query(PX[k], k=12)
                o = d[:, -1] < 0.5 * pz[k]
                if o.sum() >= 15:
                    return np.log(np.median(alb[s][i[o]], 1) + 2e-3) - np.log(C[c][o] + 2e-3)
        s = S_[:, c]
        o = (hd[ID] > 0.6) & (HW[ID] > 0.03) & (s.max(1) > 0.5)
        if o.sum() <= 25:
            return None
        return np.log(alb[ID][o] + 2e-3) - np.log(C[c][s[o].argmax(1)] + 2e-3)

    BAD = np.zeros(len(Wn))
    SPR = {}
    hv = float(step(0.0, 1.2, np.float32(WQ)))
    # 멀은 회색 털이 흰 털의 그늘처럼 보인다. 그늘로 보고 지우면 온몸이 하얘진다
    merle = float(step(0.5, 1.5, np.float32(job.read["merle"])))
    # 온몸이 흰 강아지는 색기 없이 많이 어두운 곳도 무늬가 아니라 그늘이다
    WS = 0.9 * hv * float(step(0.85, 0.94, np.float32(job.read["one"])))
    for k in ph:
        check()
        c = Wn == k
        # 이 사진의 빛 색을 얼굴 털의 색으로 되돌린다
        r = face_ratio(k, c)
        top, white_ = white_fur(C[c][ON[c] < 0.5], hv * (1 - CR))
        C[c] = white_shade(C[c], top, white_)
        if r is not None:
            br_ = r.mean(1, keepdims=True)
            fix = np.clip(np.median(br_) + np.median(r - br_, 0), -0.8, 0.9)
            keep = white_kept(top, white_, fix)
            pale = C[c][:, 2] / np.maximum(C[c][:, 0], 1e-4) / (top[2] / top[0])
            pale = step(0.42, 0.58, pale.astype(np.float32))[:, None]
            say(k, "흰 털 지킴", np.round(np.exp(keep - fix), 2).tolist())
            C[c] = C[c] * np.exp(fix + (keep - fix) * pale)  # 갈색 털은 얼굴의 갈색에 그대로 맞춘다
        # 그늘 빼기: 색은 같은데 조금 어둡기만 한 자리는 그늘로 보고, 아주 어둡거나 색이 다른 자리는 무늬로 본다
        xy = YX[c].astype(float)
        L = np.log(C[c] @ LUM + 2e-3)
        ref = np.percentile(L, 66)
        near_ = step(-1.9 - WS, -1.1 - WS, (L - ref).astype(np.float32))
        d = ((xy[:, None] - xy[None]) ** 2).sum(-1)
        a = np.exp(-d / (2 * 5.0**2)) * (near_ + 1e-3)
        sm = (a * L).sum(1) / a.sum(1)
        ch = np.log(C[c] + 2e-3) - L[:, None]
        rc = np.median(ch[np.abs(L - ref) < 0.5], 0)
        dc = np.linalg.norm(ch - rc, axis=1)
        dk = L < ref - 1.2
        near_d = (d[:, dk].min(1) <= 2.1) if dk.any() else dk
        BAD[c] = (
            near_d
            * float(0.02 <= dk.mean() < 0.16)
            * float(step(0.12, 0.30, np.float32(np.exp(ref))))
        )
        flat = (dc < 0.35) & (np.abs(L - ref) < 1.0)
        SPR[k] = float(L[flat].std()) if flat.sum() > 15 else 0.5
        light = float(step(0.05, 0.22, np.float32(np.exp(ref))))
        fl = light * near_ * np.exp(-((dc / 0.30) ** 2)) * 0.95 * (1 - merle)
        C[c] = C[c] * np.exp(fl * (ref - sm))[:, None]
        say(k, "그늘로 본 비율", round(float(fl.mean()), 2))
    # 흰 다리와 가슴은 바닥에 비친 빛과 몸 그늘 때문에 누런 회색으로 찍힌다. 얼굴의 흰 털에 맞춘다
    ne = float(step(0.70, 0.95, np.float32(job.read["neutral"])))
    if hv > 0 and n:
        low = PM[bk][:, [1, 2, 3]].sum(1)
        for k in ph:
            c = np.flatnonzero((Wn == k) & (low > 0.5) & (ON < 0.5))
            if len(c) < 15:
                continue
            L = C[c] @ LUM
            hi = np.percentile(L, 90)
            if hi < 0.10:
                continue
            lt = np.median(C[c][L > 0.8 * hi], 0)
            br_ = C[c][:, 2] / np.maximum(C[c][:, 0], 1e-4)  # 새까맣게 찍힌 칸도 있다
            r_ = (L / hi).astype(np.float32)
            # 갈색이 있는 강아지는 가장 밝은 다리가 정말 흰색일 때만, 그 흰색과 색기가 같은 칸만 밝힌다
            w_ = ne * step(0.25, 0.55, r_)
            w_ = np.maximum(
                w_,
                (1 - ne)
                * step(0.55, 0.66, np.float32(lt[2] / lt[0]))
                * step(0.74, 0.88, (br_ / (lt[2] / lt[0])).astype(np.float32))
                * step(0.15, 0.40, r_),
            )
            w_ = (hv * w_)[:, None]
            goal = 0.78 * lin(np.array([247, 240, 226]) / 255.0)
            say(
                k,
                "흰 다리",
                (ENC(lt) * 255).astype(int).tolist(),
                "밝힌 칸",
                int((w_ > 0.5).sum()),
                "/",
                len(c),
            )
            # 많이 어두운 칸일수록 많이 밝힌다
            C[c] = C[c] * np.exp(
                w_ * np.log(np.clip(goal / np.maximum(C[c], 0.35 * lt), 1.0, 5.0)) * 0.85
            )
    C, odd = like_photo.same_photos(C, ZP * (ON < 0.5)[:, None], Wn)
    say("혼자 캄캄하거나 환한 사진", {k: round(float(odd[Wn == k].max(initial=0)), 2) for k in ph})
    ZP = ZP.copy()  # 그런 사진의 몸 색은 뒤에서 털 색을 사진과 견줄 때도 안 믿는다
    ZP[:, like_photo.HEAD :] *= 1 - odd[:, None]
    Cl = np.log(np.clip(C, 0.004, 1.0))
    GP = PM[bk]
    L0 = np.exp(Cl) @ LUM
    dark = L0 < min(0.10, 0.20 * np.median(L0))
    UN = np.zeros(len(Wn))
    mn = min(SPR.values())
    for k in ph:
        UN[Wn == k] = 0.15 * np.clip(
            (SPR[k] - mn) / 0.30, 0, 1
        )  # 그늘이 심하게 진 사진은 더 고른 사진이 있으면 덜 쓴다
    UN += 0.15 * odd
    br = [(b_, v) for b_, v in job.read["breeds"] if not b_.startswith("mixed")][:5]
    w_ = np.exp(0.55 * (np.array([v for _, v in br]) - br[0][1]))
    DB = float(w_ @ np.array([b_ in DARK_BACK for b_, _ in br]) / w_.sum())
    black_ears = float(w_ @ np.array([b_ in BLACK_EARS for b_, _ in br]) / w_.sum())
    # 시바견의 흰 볼이나 퍼그의 검은 주둥이처럼 얼굴에 늘 다른 색이 있는 품종. 얼굴을 한 색으로 고르게 하지 않는다
    two_tone = float(w_ @ np.array([b_ in MASKED | PATTERNED for b_, _ in br]) / w_.sum())
    masked = float(w_ @ np.array([b_ in MASKED for b_, _ in br]) / w_.sum())
    always = float(br[0][0] in ALWAYS_MASKED)
    # 빛은 위에서 와서 등처럼 위를 보는 자리에는 그늘이 안 진다. 거기까지 이어진 검은 곳은 품종과 상관없이 검은 털이다
    FUR = np.zeros(len(Wn))
    nz = G[ID[bk]][:, 2]
    for k in ph:
        c = np.flatnonzero((Wn == k) & dark & (GP[:, 4:6].sum(1) < 0.5) & (ON < 0.5))
        if len(c) < 4:
            continue
        im, m = ph[k]
        cl = np.asarray(Image.fromarray(job.found[k].mask).resize(im.size, Image.NEAREST)) > 0
        cl = nd.binary_opening(cl & ~m, iterations=2)
        by = np.zeros(len(Wn))  # 목줄 바로 옆의 검은 칸은 덜 지워진 목줄이다
        if cl.any():
            x, y = np.clip(PX[k].astype(int), 0, np.array(im.size) - 1).T
            by[Wn == k] = nd.distance_transform_edt(~cl)[y, x] < 1.5 * pz[k]
        un = YX[c]
        white = np.percentile(L0[Wn == k], 85)
        # 그늘진 갈색 털은 어두워도 붉은 기가 남는다
        grey = step(0.5, 0.8, (C[c, 2] / np.maximum(C[c, 0], 1e-4)).astype(np.float32))
        FUR[c] = black_fur(un, nz[c] > 0.3, by[c], L0[c] / white, GP[c, 0] * grey)
        say(k, "검은 칸", len(c), "그중 털", round(float(FUR[c].mean()), 2))
        if FUR[c].max() > 0:
            FUR[Wn == k] = np.maximum(
                FUR[Wn == k], FUR[c][np.abs(YX[Wn == k][:, None] - un[None]).max(-1).argmin(1)]
            )
    say(
        "얼굴 자리의 칸",
        {k: round(float(ON[Wn == k].mean()), 2) for k in ph},
        "몸통 칸",
        int(((ON < 0.5) & (GP[:, 0] > 0.5)).sum()),
    )
    say("등이 검은 품종", round(DB, 2), "가운데 밝기", round(float(np.median(L0)), 3))
    say("그늘 차이", {k: round(v, 2) for k, v in SPR.items()})
    # 몸통이 거의 안 찍혔으면 얼굴과 귀의 털 색이라도 몸통에 잇는다
    few = float(step(20, 90, np.float32(((ON < 0.5) & (GP[:, 0] > 0.5)).sum())))
    f32 = lambda x: np.asarray(x, np.float32)
    black = f32(((1.0 - 0.85 * DB) * dark + 0.35 * (1 - DB) * BAD) * (1 - FUR))
    S2, st, pc = cell_colors(S_, AT, f32(UN), PM, GP, black, f32(0.30 * ON), few, Cl)
    conf = st[:, 0].clip(0.05)
    _, nb = cKDTree(np.c_[root[ID], G[ID] * 0.02]).query(
        np.c_[root[ID], G[ID] * 0.02], k=9, workers=CORES
    )
    lm = pc @ LUM
    od = np.argsort(lm[nb], 1)[:, 3:6]
    md3 = np.take_along_axis(nb, od, 1)
    pc = 0.35 * pc + 0.65 * pc[md3].mean(1)
    # 왼쪽과 오른쪽이 색은 같고 밝기만 다르면 어두운 쪽은 그늘로 본다
    dm, jm = cKDTree(np.c_[root[ID] * [-1, 1, 1], G[ID] * [-1, 1, 1] * 0.02]).query(
        np.c_[root[ID], G[ID] * 0.02], workers=CORES
    )
    ep = np.exp(pc)
    l1 = ep @ LUM
    l2 = l1[jm]
    c1 = np.log(ep + 2e-3) - np.log(l1 + 2e-3)[:, None]
    g_ = np.log((l2 + 2e-3) / (l1 + 2e-3))
    up = (
        np.clip(g_, 0, 0.9)
        * (dm < 0.03)
        * np.exp(-((np.linalg.norm(c1 - c1[jm], axis=1) / 0.30) ** 2))
        * step(0.03, 0.12, l1)
        * step(1.3, 0.8, g_)
    )
    pc = pc + 0.85 * up[:, None]
    R = root[ID]
    leg = np.flatnonzero(PM[:, [1, 2, 3]].sum(1) > 0.5)
    if len(ph) > 1 and len(leg) > 40:
        lit = np.zeros(len(leg))  # 같은 자리를 찍은 사진들 가운데 가장 밝은 것
        for k in ph:
            c = np.flatnonzero((Wn == k) & (ON < 0.5))
            if len(c):
                t = S2[np.ix_(leg, c)]
                same = t.max(1) > st[leg, 0] - 0.08
                lit = np.maximum(lit, same * L0[c[t.argmax(1)]])
        pc[leg] = clear_shade(pc[leg], R[leg], lit)
    PC = np.r_[pc, pc]
    CF = np.r_[conf, conf] * np.r_[np.ones(len(conf)), np.full(len(conf), 0.6)]
    PT = np.r_[PM, PM]
    d, i = close_cells()
    body = near_colors(d, i, CF, PT, part, PC)
    if n:
        a_, w_ = RF
        if not B.EAR_UP:
            # 사진의 귀나 수염이 3D보다 길면 가슴에 그 짙은 색이 찍힌다. 얼굴이나 귀로 읽힌 칸이고, 온몸에서 찾은 색보다
            # 훨씬 어두우면 못 본 것으로 친다. 귀 끝은 가슴으로 읽히기도 해서, 귀와 한 덩어리로 이어진 짙은 칸도 귀로 본다.
            # 같은 자리가 다른 사진에서 훨씬 밝게 보여도 가려졌거나 그늘진 것이다
            seen_, all_ = np.zeros(len(collar)), np.full(len(collar), 1e-6)
            bright = np.zeros(len(collar))
            face_ = GP[:, 4:6].sum(1)
            light_ = np.exp(Cl) @ LUM
            for k in ks:
                c = np.flatnonzero(Wn == k)
                if len(c) < 8:
                    continue
                at = tuple(np.rint(YX[c] / np.diff(np.unique(YX[c])).min()).astype(int).T)
                dim = np.zeros((at[0].max() + 1, at[1].max() + 1), bool)
                dim[at] = light_[c] < 0.4 * np.median(light_[c])
                lump = nd.label(dim)[0][at]
                part = np.bincount(lump, face_[c]) / np.maximum(np.bincount(lump), 1)
                ear_ = np.maximum(face_[c], step(0.35, 0.55, part[lump]) * (lump > 0))
                _, i = cKDTree(PX[k]).query(UB[k], k=3, workers=CORES)
                v_ = out[k][1][collar] ** 4
                seen_ += v_ * ear_[i].mean(1)
                all_ += v_
                bright = np.maximum(bright, out[k][0][collar] @ LUM * (out[k][1][collar] > 0.04))
            dim = a_[collar] @ LUM + 0.01
            miss = np.maximum(
                step(0.38, 0.62, (seen_ / all_).astype(np.float32)),
                step(2.2, 3.2, (bright / dim).astype(np.float32)),
            )
            miss *= step(1.4, 2.2, (body[collar] @ LUM / dim).astype(np.float32))
            miss *= step(B.MOUTH[0][2], B.MOUTH[0][2] - 0.015, P[collar, 2])
            say("가슴에 비친 얼굴", round(float(miss[w_[collar] > 0.05].mean()), 3))
            w_ = w_.copy()
            w_[collar] *= 1 - miss
        o = w_ > 0.05
        if o.sum() > 300:
            d, i = cKDTree(np.c_[root, G * 0.01][o]).query(
                np.c_[root, G * 0.01][o], k=12, workers=CORES
            )
            a_ = a_.copy()
            a_[o] = np.median(a_[o][i], 1)
            # 짧은 털은 얼굴 뒤로 둘러선 털이 없어, 조금만 어긋나도 사진 속 주둥이나 목줄이 어깨에 찍힌다
            w_ = (w_ * (0.20 if SM else 0.92))[:, None]
            say(
                "목도리 털",
                int(o.sum()),
                "밝기",
                round(float(np.median(body[o] @ LUM)), 3),
                "→",
                round(float(np.median(a_[o] @ LUM)), 3),
            )
            body = np.exp(
                np.log(body + 2e-3) * (1 - w_) + np.log(np.clip(a_, 0.002, 1) + 2e-3) * w_
            )
        # 가려진 볼 아래는 옆의 검은 볼 색으로 채워져 있다. 사진에서 볼 아래로 보이는 털이 밝고 목도 희면(보더콜리, 허스키) 얼굴의 흰 털 색으로 바꾼다
        under = np.concatenate(under)
        La = alb @ LUM
        wh = mk & head
        wh = wh & (La > 0.72 * np.percentile(La[wh], 92))
        lw = np.flatnonzero((hd > 0.3) & (P_["ear"] < 0.3) & (q[:, 2] < B.NOSE[2]) & ~mk)
        nk = np.flatnonzero((P_["neck"] > 0.5) & (hd < 0.4))
        if len(under) > 300 and len(nk) > 300 and len(lw) and wh.sum() > 100:
            hi = np.median(alb[wh], 0)
            d, i = cKDTree(under[:, :3]).query(q[lw], k=60, workers=CORES)
            nw = np.median((body[nk] @ LUM)[cKDTree(q[nk]).query(q[lw], k=60, workers=CORES)[1]], 1)
            w_ = (
                step(0.45, 0.70, under[i, 3].mean(1).astype(np.float32))
                * step(0.030, 0.015, np.median(d, 1).astype(np.float32))
                * step(0.60, 0.35, (La[lw] / (hi @ LUM)).astype(np.float32))
                * step(0.35, 0.60, (nw / (hi @ LUM)).astype(np.float32))
                * float(step(0.28, 0.42, np.float32(hi @ LUM)))
            )
            alb[lw] = alb[lw] * (1 - w_)[:, None] + hi * w_[:, None]
            HW[lw] = np.maximum(HW[lw], 0.05 * w_)
            say("볼 아래 흰 털", int((w_ > 0.5).sum()), "/", len(lw))
    kf = (
        (
            step(0.35, 0.8, hd)
            * np.maximum(
                np.maximum(np.clip(HW / 0.03, 0, 1), HF),
                step(-0.17, -0.19, root[:, 1]) * (HW > 0.01),
            )
        )[:, None]
        if n
        else np.zeros((len(root), 1))
    )
    fa = (kf[:, 0] > 0.6) & (hd > 0.5)
    fb = kf[:, 0] <= 0.6
    if (
        fa.sum() > 400
    ):  # 사진을 비춘 얼굴과 짝을 찾아 칠한 몸이 만나는 곳에 금이 가지 않게, 몸 색을 얼굴 색 쪽으로 서서히 옮긴다
        fa = np.flatnonzero(fa)[::4]
        d, i = cKDTree(root[fa]).query(root[fb], k=15, distance_upper_bound=0.12, workers=CORES)
        r = np.log(alb[fa] + 3e-3) - np.log(body[fa] + 3e-3)
        r = np.r_[r, np.zeros((1, 3))][i].mean(1)  # 멀어서 못 찾은 자리는 0
        body[fb] *= np.exp(
            (0.9 * np.exp(-((d[:, 0] / 0.035) ** 2)))[:, None] * np.clip(r, -0.9, 0.9)
        )
    full = body * (1 - kf) + alb * kf
    full[:, 1] = np.minimum(full[:, 1], full[:, 0] * 0.965)
    full[:, 2] = np.minimum(full[:, 2], full[:, 1] * 0.955)
    say("흰 꼬리 끝", tips)
    if WQ > 0 and True in tips and False not in tips:
        tl = np.flatnonzero(P_["tail"] > 0.5)
        s_ = along_tail(q[tl])[0] / (len(B.TAIL) - 1)
        w_ = step(0.60, 0.72, s_ + 0.04 * np.sin(np.arctan2(q[tl, 0], q[tl, 2]) * 3))[:, None]
        t_ = full @ LUM
        t_ = np.median(full[t_ >= np.percentile(t_, 80)], 0)
        full[tl] = full[tl] * (1 - w_) + np.maximum(full[tl], t_) * w_
    rf_ = lin(np.array([250, 247, 240]) / 255.0)
    rf = rf_ @ LUM
    Lf = full @ LUM
    pk = max(np.percentile(Lf, 96), rf * 0.8)
    t_ = rf * 0.72
    big = Lf > t_
    full[big] *= ((t_ + (Lf[big] - t_) * (0.28 * rf) / max(pk - t_, 0.28 * rf)) / Lf[big])[:, None]
    full = np.clip(full, 0.004, 0.95)
    if (
        n and V["coat"]["type"] in ("long", "wire") and WQ > 0
    ):  # 흰 강아지의 긴 수염은 끝이 누렇게 물든 경우가 많다. 짝을 찾아 읽은 수염 색이 얼굴보다 누러면 그 색기를 따른다. 붉은 것은 혀가 비친 것이라 뺀다
        bw = (
            step(0.3, 0.7, P_["muzzle"])
            * step(0.008, 0.016, sl.astype(np.float32))
            * step(-0.002, -0.010, (q[:, 2] - B.NOSE[2]).astype(np.float32))
        )
        lb, lf = body @ LUM, full @ LUM
        yb, yf = (
            body[:, 2] / np.maximum(body[:, 0], 1e-3),
            full[:, 2] / np.maximum(full[:, 0], 1e-3),
        )
        w_ = (
            0.85
            * bw
            * step(0.95, 0.75, yb / np.maximum(yf, 1e-3))
            * step(1.40, 1.25, body[:, 0] / np.maximum(body[:, 1], 1e-3))
        )[:, None]
        full = (
            full * (1 - w_)
            + body
            * (lf / np.maximum(lb, 1e-3) * np.clip(lb / np.maximum(lf, 1e-3), 0.55, 1.0))[:, None]
            * w_
        )
        YB = w_[:, 0]
        say("누런 수염", round(float(w_[bw > 0.5].mean()) if (bw > 0.5).any() else 0, 2))
    else:
        YB = 0.0
    if (
        n and not B.EAR_UP
    ):  # 3D 귀가 사진 속 귀 밖으로 조금 나간 자리에는 뒤의 등이나 가슴 색이 비친다. 사진에서 몸으로 읽힌 칸이면 못 본 것으로 친다
        e_ = np.flatnonzero(P_["ear"] > 0.4)
        bd = np.zeros(len(e_))
        wt = np.full(len(e_), 1e-6)
        HE = HW.copy()
        for k in ks:
            c = np.flatnonzero(Wn == k)
            if len(c) < 8:
                continue
            z = proj(np.array([B.EYE]), np.array(C_[k]["cam"]), C_[k]["f"], 2, 2)[1][0]
            # 강아지가 작게 찍혀 칸 하나가 귀의 반쯤을 덮으면, 귀를 몸으로 잘못 읽었을 수 있어 안 믿는다
            sure = step(0.42, 0.30, np.float32(pz[k] * z / (B.P["ew"] * C_[k]["f"])))
            d, i = cKDTree(PX[k]).query(UU[k], k=3, workers=CORES)
            v_ = out[k][1][e_] ** 4
            bd += sure * v_ * GP[c[i]][..., [0, 1, 2, 3, 6]].sum(-1).mean(1)
            wt += v_
        HE[e_] = HW[e_] * step(0.62, 0.38, (bd / wt).astype(np.float32))
        say(
            "귀에 비친 몸",
            round(float((bd / wt > 0.5)[HW[e_] > 0.03].mean()) if (HW[e_] > 0.03).any() else 0, 2),
        )
        HW = HE
    if n and not B.EAR_UP:
        w_ = np.clip(HW / 0.05, 0, 1)
        o = P_["ear"] > 0.4
        # 귀의 테두리보다 한가운데가 귀의 색을 더 잘 말한다. 덜 보인 자리는 잘 보인 자리의 색을 잇는다
        o &= HW > max(0.03, 0.45 * np.percentile(HW[o], 90))
        z_ = (P_["ear"] > 0.4) & ~o
    if n and not B.EAR_UP and o.sum() > 150 and z_.sum():
        d, i = cKDTree(q[o]).query(q[z_], k=int(np.clip(0.25 * o.sum(), 16, 160)), workers=CORES)
        alb[z_] = np.median(alb[o][i], 1)
        w_[z_] = step(
            0.090, 0.030, d[:, 0].astype(np.float32)
        )  # 귀 끝처럼 살짝 가려진 자리는 바로 옆의 보이는 귀 색을 잇는다
    if n and not B.EAR_UP:
        w_ = (step(0.35, 0.8, P_["ear"]) * w_ * 0.88)[:, None]
        full = (
            full * (1 - w_) + alb * w_
        )  # 처진 귀: 사진에 보이는 자리는 비춘 색을 쓴다(귀에 있는 검은 무늬)
    if (
        n and not B.EAR_UP and SM
    ):  # 짧은 털의 처진 귀는 대개 한 색이다. 사진의 그늘과 주름이 얼룩으로 남지 않게 귀 안의 밝기 차이를 줄인다. 색이 다른 무늬는 남긴다
        e_ = np.flatnonzero(P_["ear"] > 0.5)
        l_ = np.log(full[e_] + 2e-3)
        d, i = cKDTree(q[e_]).query(q[e_], k=min(160, len(e_)), workers=CORES)
        m_ = np.median(l_, 0)
        a_ = l_[i].mean(1)
        lc = np.log(full[e_] + 2e-2)
        mc = np.median(lc, 0)
        ac = lc[i].mean(1)
        dc = np.linalg.norm((ac - ac.mean(1, keepdims=True)) - (mc - mc.mean()), axis=1)
        w_ = (
            0.80
            * step(2.3, 1.5, np.abs(a_.mean(1) - m_.mean()).astype(np.float32))
            * step(1.15, 0.75, dc.astype(np.float32))
        )[:, None]
        t = m_ + 0.30 * (a_ - m_)
        full[e_] = np.exp(l_ * (1 - w_) + t * w_) - 2e-3
    if (
        B.EAR_UP and n
    ):  # 선 귀: 귓속은 사진에 비춘 색을 같이 쓰고, 바깥쪽이 어느 사진에도 안 보이면 귓속 색이 아니라 정수리 털 색을 잇는다
        eb = only(P_["ear"] > 0.01, B.ear_back)
        w_ = (P_["ear"] * step(0.05, -0.15, eb) * 0.85 * np.clip(HW / 0.08, 0, 1))[:, None]
        full = full * (1 - w_) + alb * w_
        ob = ear & (eb > -0.05)
        sr = (
            (HW > 0.02)
            & (P_["skull"] > 0.6)
            & (q[:, 2] > B.EYE[2] + 0.022)
            & (q[:, 1] > -0.245)
            & (q[:, 0] > 0.010)
        )
        rim = ear & (eb > -0.12) & (HW > 0.06)
        vs = float((HW[ob] > 0.04).mean()) if ob.any() else 1.0
        say("귀 바깥이 보인 비율", round(vs, 2), "본 정수리", int(sr.sum()))
        if vs < 0.45 and sr.sum() > 60 and ob.sum() > 40:
            w_ = step(-0.05, 0.20, eb[ob])[:, None] * float(step(0.45, 0.25, np.float32(vs)))
            cap = np.exp(np.median(np.log(alb[sr] + 2e-3), 0))
            c_ = np.repeat(cap[None], ob.sum(), 0)
            within = ear & (eb < -0.15) & (HW > 0.06)
            if within.sum() > 60:
                # 귓속이 까맣게 찍혔는데 정수리가 희면 귀 전체가 까만 강아지다. 분홍 살은 그늘져도 그만큼 어둡지 않다
                deep = np.exp(np.median(np.log(alb[within] + 2e-3), 0))
                l_in, l_cap = like_photo.lab(np.stack([deep, cap]))[:, 0]
                black_ear = float(
                    step(40, 30, np.float32(l_in)) * step(22, 36, np.float32(l_cap - l_in))
                )
                c_ = c_ * (1 - black_ear) + deep * black_ear
                w_ = np.maximum(w_, black_ear)
                say("귓속과 정수리의 밝기", round(float(l_in)), round(float(l_cap)), black_ear)
            say("귀 테두리에서 본 바깥 털", int(rim.sum()), (ENC(cap) * 255).astype(int).tolist())
            if rim.sum() > 60:
                d, i = cKDTree(q[rim]).query(q[ob], k=30, workers=CORES)
                e_ = np.exp(np.median(np.log(alb[rim][i] + 2e-3), 1))
                a = 0.7 * np.exp(-((d[:, 0] / 0.020) ** 2))[:, None]
                c_ = np.exp(np.log(c_) * (1 - a) + np.log(e_) * a)
            full[ob] = full[ob] * (1 - w_) + c_ * w_
    if (
        B.kind == "prick" and n
    ):  # 선 귀의 테두리는 바깥쪽 털이 넘어온 것이라 바깥 색이다(허스키의 검은 테)
        A_, u_ = V_(*B.EAR_AT), nrm(V_(*B.EAR_TIP) - V_(*B.EAR_AT))
        f_ = V_(*B.EAR_FACE)
        f_ = nrm(f_ - (f_ @ u_) * u_)
        e_ = np.flatnonzero(P_["ear"] > 0.7)
        h_ = (q[e_] - A_) @ u_
        x_ = (q[e_] - A_) @ np.cross(u_, f_)
        b_ = (h_ / 0.003).astype(int)
        b_ -= b_.min()
        lo, hi = np.full(b_.max() + 1, 9.0), np.full(b_.max() + 1, -9.0)
        np.minimum.at(lo, b_, x_)
        np.maximum.at(hi, b_, x_)
        lo, hi = nd.median_filter(lo, 3), nd.median_filter(hi, 3)
        rm = np.zeros(len(root))
        rm[e_] = step(
            0.0062,
            0.0030,
            np.minimum(np.minimum(x_ - lo[b_], hi[b_] - x_), (h_.max() - h_) * 0.8).astype(
                np.float32
            ),
        ) * step(0.008, 0.018, h_.astype(np.float32))
        src = ear & (eb > 0.25)
        o = (rm > 0.05) & (eb <= 0.25)
        if src.sum() > 60 and o.sum() > 30:
            d, i = cKDTree(q[src]).query(q[o], k=16, workers=CORES)
            w_ = (0.90 * rm[o] * step(0.030, 0.012, d[:, 0].astype(np.float32)))[:, None]
            full[o] = full[o] * (1 - w_) + np.median(full[src][i], 1) * w_
    if (
        B.kind == "semi"
    ):  # 앞으로 꺾인 귀 끝은 귀의 바깥쪽이라, 사진의 귓속 색이 아니라 귀 바깥 털 색을 잇는다
        C_t = where()
        tp = B.tipped(C_t)[0]
        bk = ear & (tp < 0.1) & (B.ear_back(C_t) > 0.2)
        if (tp > 0.3).sum() > 20 and bk.sum() > 50:
            d, i = cKDTree(q[bk]).query(q[tp > 0.02], k=24, workers=CORES)
            w_ = tp[tp > 0.02][:, None]
            full[tp > 0.02] = full[tp > 0.02] * (1 - w_) + np.median(full[bk][i], 1) * w_
    eb0 = B.ear_back(where()) if B.kind == "drop" else np.zeros(len(root))
    # 온몸이 한 색인 강아지: 사진의 그늘과 비친 빛이 얼룩으로 남지 않게 색을 고르게 한다
    so = one_color(job)
    sc_ = so
    gy = float(
        step(0.85, 0.98, np.float32(job.read["neutral"]))
        * step(1.5, 3.0, np.float32(job.read["solid"]))
        * step(0, -2.0, np.float32(WQ))
    )
    so *= 1 - 0.45 * float(step(0.42, 0.25, np.float32(job.read["shade"]))) * (1 - 0.8 * gy)
    so = max(so, 0.92 * CR * (so > 0))  # 진한 털은 얼굴과 귀의 밝기 차이를 남긴다
    gr = 0.0
    if so > 0:
        lg = np.log(full @ LUM + 2e-3)
        ch = np.log(full + 2e-3) - lg[:, None]
        up_ = lg > np.percentile(lg, 40)
        r0 = np.percentile(lg, 62)
        _, lit, cw = calm
        r0 = r0 + 0.55 * max(0, min(max(lit.values()), r0 + 0.9) - r0)  # 가장 밝게 찍힌 사진의 밝기
        rc = np.median(ch[up_], 0)
        gr = float(
            step(0.6, 0.2, np.float32(job.read["neutral"]))
            * step(0.42, 0.25, np.float32(job.read["shade"]))
        )  # 갈색·빨강 단색 털의 윤기는 흰빛이 섞인 것이라, 덜 섞인(진한) 쪽 색을 고른다
        if gr > 0:
            R_ = full.min(1) / np.maximum(full.max(1), 1e-3)
            dk = R_ < np.percentile(R_, 35)
            rc = rc * (1 - gr) + np.median(ch[dk], 0) * gr
            r0 = r0 - 0.20 * gr
        t0_, l0_ = ch[:, 0] - ch[:, 2], lg.copy()
        if cw:  # 크림색 강아지: 사진 속 털의 색기를 따른다. 풀빛은 덜어 낸다
            c_ = np.median(cw, 0)
            c_[2] = np.clip(c_[2], c_[0] * 0.56, c_[0] * 0.80)
            c_[1] = np.clip(c_[1], 0.508 * (c_[0] + c_[2]), c_[0] * 0.93)
            c_ = 1.25 * np.log(c_ / (c_ @ LUM))
            ch = ch + 0.75 * CR * (c_ - ch)
            rc = rc + 0.75 * CR * (c_ - rc)
            say("크림색", (np.exp(c_)).round(2).tolist())
        q62 = np.percentile(lg, 62)
        r0 = r0 + sum(
            P_[p] * float(np.clip(np.percentile(lg[P_[p] > 0.6], 62) - q62, -0.7, 0.25)) * 0.85
            for p in ("ear", "skull", "muzzle")
            if (P_[p] > 0.6).sum() > 200
        )
        d_ = lg - r0
        full = np.exp(
            np.where(
                d_ < 0,
                lg + so * (r0 + (0.22 + (0.40 - 0.28 * CR) * hd * kf[:, 0]) * d_ - lg),
                lg + sc_ * (r0 + (0.34 + 0.08 * hd * kf[:, 0]) * d_ - lg),
            )
        )[:, None] * np.exp(ch + sc_ * 0.75 * (rc - ch))
        say("한 색", round(so, 2), (ENC(np.exp(np.median(r0) + rc)) * 255).astype(int).tolist())
        # 고르게 하면서 지워진 작은 무늬를 되살린다: 눈 둘레의 갈색, 콧등의 자국, 귀 끝의 진한 색. 양쪽에 다 있는 것만 무늬로 보고 한쪽에만 있으면 빛으로 본다
        if n:
            er = P_["ear"] > 0.5
            fc = (hd > 0.5) & ~er & (HW > 0.05)
            dt_, dl_ = np.zeros(len(root)), np.zeros(len(root))
            for z_, k_, one_ in ((fc, 16, True), (er, 90, False)):
                if z_.sum() < 400:
                    continue
                Tz = cKDTree(np.c_[root, G * 0.004][z_])
                _, i = Tz.query(np.c_[root, G * 0.004][z_], k=k_, workers=CORES)
                t_, l_ = np.median(t0_[z_][i], 1), np.median(l0_[z_][i], 1)
                dm_, j = Tz.query(
                    np.c_[root * [-1, 1, 1], G * [-1, 1, 1] * 0.004][z_], workers=CORES
                )
                far = dm_ > 0.006
                base_t, base_l = (
                    np.median(t0_[fc]) if fc.sum() > 400 else np.median(t_),
                    l_[::7][
                        cKDTree(root[z_][::7]).query(
                            root[z_], k=min(len(l_[::7]), 260), workers=CORES
                        )[1]
                    ].mean(1),
                )
                a_, b_ = t_ - base_t, l_ - base_l
                if one_:
                    mn, mx = np.minimum(a_, a_[j]), np.maximum(b_, b_[j])
                    a_, b_ = (
                        np.where(far, a_ * 0.3, np.where(mn > 0.02, (a_ + a_[j]) / 2, mn)),
                        np.where(far, b_ * 0.3, np.where(mx < -0.05, (b_ + b_[j]) / 2, mx)),
                    )
                else:
                    a_, b_ = (a_ + a_[j]) / 2, (b_ + b_[j]) / 2
                dt_[z_] = np.clip(a_, 0, 0.60)
                dl_[z_] = np.clip(b_, -0.80, 0)
            g_ = sc_ * step(0, 0.05, np.maximum(dt_, -dl_).astype(np.float32))
            full = (
                full
                * np.exp(0.80 * (1 - 0.95 * gy) * g_ * dl_)[:, None]
                * np.exp(
                    (1.1 * (1 - 0.9 * gy) * g_ * dt_)[:, None] * np.array([0.36, -0.04, -0.64])
                )
            )
            say(
                "작은 무늬",
                "갈색",
                np.percentile(dt_[fc], [50, 90, 98]).round(2).tolist() if fc.any() else 0,
                "진한 곳",
                np.percentile(dl_[fc], [2, 10, 50]).round(2).tolist() if fc.any() else 0,
                "귀",
                round(float(np.median(dt_[er])), 2) if er.any() else 0,
            )
    # 흰 털은 사진마다 다른 조명 기운을 덜어 내고, 어두운 털은 3D에서 그늘이 더해지는 만큼 밝힌다
    t_ = full[:, 1] / np.maximum(full[:, 2], 1e-3)
    full[:, 1] = np.minimum(
        full[:, 1], full[:, 0] / (1 + 0.35 * np.clip(t_ - 1.12, 0, 3))
    )  # 풀색: 털에는 없는 색이라 갈색 쪽으로
    t_ = full[:, 0] / np.maximum(full[:, 1], 1e-3)
    full[:, 2] = np.minimum(
        full[:, 2],
        np.where(
            (P_["ear"] > 0.4) & ((B.kind != "drop") | (eb0 < -0.2)),
            9.0,
            full[:, 1] * np.clip(1.0 - 0.55 * (t_ - 1.05), 0.60, 0.97),
        ),
    )  # 분홍·보라도 털에는 없는 색이라 갈색 쪽으로
    t_ = full[:, 0] / np.maximum(full[:, 1], 1e-3)
    w_ = step(0.28, 0.52, full @ LUM)
    full[:, 2] = np.minimum(
        full[:, 2], full[:, 1] * (1 - w_ * (1 - 1 / np.maximum(t_, 1.0)))
    )  # 옅은 분홍빛은 크림색으로
    Lf = full @ LUM
    full = Lf[:, None] + (full - Lf[:, None]) * (1.0 - 0.55 * step(0.022, 0.008, Lf))[:, None]
    wh = (
        (step(0.22, 0.50, Lf) * step(0.52, 0.78, full[:, 2] / np.maximum(full[:, 0], 1e-3)))[
            :, None
        ]
        * 0.80
        * (1 - 0.65 * CR)
    )
    wh = np.maximum(
        wh,
        0.75
        * (1 - 0.8 * CR)
        * float(step(1.5, 3.5, np.float32(job.read["white"])))
        * step(0.06, 0.25, Lf)[:, None],
    )
    c_ = full[:, 2] / np.maximum(full[:, 0], 1e-3)
    rw = np.percentile(c_[wh[:, 0] > 0.3], 72) if (wh[:, 0] > 0.3).sum() > 200 else 1.0
    w0 = wh
    wh = wh * step(0.66, 0.96, c_ / rw)[:, None] * (1 - YB * np.ones(len(root)))[:, None]
    wh = wh * (1 - 0.85 * (ear & (only(ear, B.ear_back) < -0.1)))[:, None]
    full = full * (1 - wh) + (rf_ / (rf_ @ LUM)) * Lf[:, None] * wh
    ws = wh[:, 0] > 0.3
    wq = job.read["white"]
    full = (
        full
        * (
            1
            + (np.clip((1.10 - 0.14 * CR) / np.percentile(Lf[ws], 60), 1, 1.9) - 1)
            * step(-1.5, 0.8, np.float32(wq))
            * (w0 / 0.80)
        )
        if ws.mean() > 0.05
        else full
    )
    # 검은 털이 있는 강아지: 색기 없는 어두운 회색은 털이 회색인 것이 아니라 검은 털의 윤기다. 3D 화면이 윤기를 또 더하므로 그만큼 어둡게 둔다
    Lf = full @ LUM
    cr_ = 1 - full.min(1) / np.maximum(full.max(1), 1e-3)
    bk_ = (
        float(step(0.12, 0.07, np.float32(job.read["shade"])))
        * step(0.40, 0.22, cr_.astype(np.float32))
        * step(0.012, 0.035, Lf)
        * step(0.19, 0.12, Lf)
    )
    full = full * (1 - 0.42 * bk_)[:, None]
    say("검은 털의 윤기", round(float(bk_.mean()), 2))
    check()
    i = close_hairs()[1]
    sm_ = (0.5 + 0.35 * SM) * (1 - 0.7 * (1 - SM) * hd)[:, None]
    full = full * (1 - sm_) + sm_ * full[i[:, :6]].mean(1)
    # 주황 털과 회색 털이 섞인 자리는 풀빛이 돈다. 사진 속 털보다 더 풀빛이 되지 않게 막는다
    gp = [x for x in greens if x is not None]
    gm = (
        float(np.clip(np.median([np.percentile(x, 60) for x in gp]) + 0.02, 0.004, 0.045))
        if gp
        else 0.03
    )
    e_ = ENC(np.clip(full, 0, 1))
    w_ = e_[:, 1] > (e_[:, 0] + e_[:, 2]) / 2 + gm * e_.mean(1)
    e_[:, 1] = np.minimum(e_[:, 1], (e_[:, 0] + e_[:, 2]) / 2 + gm * e_.mean(1))
    full = np.where(
        w_[:, None], lin(e_) * (full @ LUM / np.maximum(lin(e_) @ LUM, 1e-5))[:, None], full
    )
    say("풀빛", round(gm, 3), round(float(w_.mean()), 2))
    # 흰 털은 빛이 털 사이로 번져 아래쪽도 밝다. 빛을 받는 방향을 조금 위로 돌리고 그늘을 옅게 한다
    wl = step(0.30, 0.72, full @ LUM)[:, None]
    shaded = lighted()
    measured = aside(ratios, shaded)
    check()
    for k in ("pts", "nor", "sCol", "sWgt"):
        b.put(k, shaded.arr(k))
    ao = b.ao()
    nr = b.arr("nor").reshape(-1, 4).astype(np.float32).copy()
    N_ = nrm(nr[:, :3] + 1e-6)
    N_[:, 1] += 0.70 * wl[:, 0] * step(0.45, -0.35, N_[:, 1])
    nr[:, :3] = nrm(N_) * 127
    nr[:, 3] += (112 - nr[:, 3]).clip(0) * 0.55 * wl[:, 0]
    b.put("nor", np.clip(np.round(nr), -127, 127))
    an = 0.62 * np.clip(ao / 0.62, 0.02, 1) ** (
        1 - (0.55 + 0.32 * float(step(1.5, 3.5, np.float32(wq)))) * wl
    )
    an = (
        np.maximum(an, 0.62 * np.interp(np.linspace(0, 1, an.shape[1]), [0, 0.75], [1.0, 0.75]))
        if SM
        else np.maximum(
            an,
            (0.62 * np.interp(np.linspace(0, 1, an.shape[1]), [0, 0.75], [0.96, 0.74]))
            * step(0.0140, 0.0085, sl)[:, None],
        )
    )  # 짧은 털은 뿌리 그늘이 점처럼 보인다
    an = np.where(P_["ear"][:, None] > 0.5, np.maximum(an, 0.62 * (0.70 + 0.22 * wl)), an)
    # 흑백이나 회색 강아지는 조명의 누런 기운을 덜고, 많이 밝힌 사진은 색이 지나치게 진해지지 않게 한다
    vb = (
        0.35 * gr * float(step(0.14, 0.08, np.float32(job.read["shade"])))
    )  # 아주 진한 갈색은 화면의 윤기에 색기가 묻힌다. 그만큼 색을 진하게 둔다
    if vb > 0:
        Lf = (full @ LUM)[:, None]
        full = Lf * ((full + 1e-3) / (Lf + 1e-3)) ** (1 + vb)
        full *= Lf / np.maximum((full @ LUM)[:, None], 1e-4)
    a = 1 - (1 - 0.30 * float(step(0.85, 0.98, np.float32(job.read["neutral"])))) * (
        1 - 0.20 * float(step(1.0, 1.8, np.float32(np.median(list(TG.values())))))
    )
    if a > 0:
        Lf = full @ LUM
        full = Lf[:, None] * np.exp(np.log((full + 2e-3) / (Lf[:, None] + 2e-3)) * (1 - a))
        say("색기 덜기", round(a, 2))
    # 화면에서 털이 받는 빛(이마는 약 1, 몸 옆은 약 .5)을 계산해, 자리마다의 차이는 반쯤 줄이고 전체 밝기는 사진 속 얼굴에 맞춘다
    gl = (glow(b, np.clip(full, 0, 1), an) @ LUM)[i].mean(1)
    s = (SEEN > 0) & (hd > 0.5) & (HW > 0.05) if n else np.zeros(len(root), bool)
    g0 = float(np.median(gl[s if s.sum() > 800 else hd > 0.5]))
    e_ = 0.5 + 0.4 * step(0.12, 0.40, full @ LUM) * step(-0.5, 1.0, np.float32(wq))
    full = full * np.clip((g0 / gl) ** e_, 0.75, 1.9)[:, None]
    C_l = full @ LUM * gl
    up_ = lambda x: np.where(x < 0.76, x, 0.0576 / (1 - np.minimum(x, 0.90)) + 0.52)
    tg = float(np.median([light * TG[k] for k, light in calm[0].items()]))
    gb = tg / float(np.median(C_l))
    gn = (
        float(np.exp(np.median(np.log(up_(SEEN[s]) + 0.004) - np.log(C_l[s] + 0.004))))
        if s.sum() > 800
        else gb
    )
    say(
        "밝기 맞춤",
        round(gn, 2),
        "몸으로 재면",
        round(gb, 2),
        "빛",
        {p: round(float(np.median(gl[P_[p] > 0.6])), 2) for p in PARTS if (P_[p] > 0.6).sum() > 50},
    )
    gn = float(
        np.clip(
            gn**0.7 * np.clip(gb, gn * 0.5, gn * 2) ** 0.3,
            1 - 0.55 * float(step(1.8, -1.0, np.float32(wq))),
            2.4,
        )
    ) * (1 - 0.24 * gr)  # 붉은 갈색 단색 털의 윤기 때문에 사진의 가운데 밝기가 털 색보다 밝다
    full = np.maximum(full * gn, 0.0040 * (1 - 0.12 * np.arange(3)))
    D_ = (full * gl[:, None]).min(1)
    QD = full @ LUM
    X_ = np.where(D_ < 0.04, np.sqrt(D_ / 6.25), D_ + 0.04)
    Sh = sheen(b, pos)
    say(
        "윤기",
        np.percentile(Sh, [50, 90]).round(3).tolist(),
        "이마",
        round(float(np.median(Sh[P_["skull"] > 0.6])), 3),
    )
    full = full + ((X_ - np.minimum(Sh, 0.75 * X_) - D_) / gl)[:, None]
    QD = QD / (full @ LUM)
    full = np.minimum(
        full,
        full
        / np.maximum(full.max(1, keepdims=True), 1e-3)
        * (0.93 + 0.07 * step(0.3, 2.0, np.float32(wq))),
    )  # 화면의 톤매핑은 세 색에서 같은 양을 빼서 어두운 털이 진하고 풀색으로 보인다. 그만큼 미리 더한다
    # 사진 속 털 가닥의 밝고 어두운 차이만큼 3D의 뭉치마다 밝기를 다르게 한다. 고르게 칠하면 검은 털이 회색으로 보인다
    am_ = float(np.clip(1.5 * np.median(bp), 0.03, 0.34)) * (0.30 if SM else 1.0)
    say("가닥 차이", [round(float(x), 3) for x in bp], round(am_, 3))
    rn = np.random.default_rng(1)
    mid = pos[:, 5]
    sd_ = rn.permutation(len(mid))[: len(mid) // 8]
    _, i = cKDTree(mid[sd_]).query(mid, workers=CORES)
    nz = (0.90 * rn.normal(0, 1, len(sd_))[i] + 0.42 * rn.normal(0, 1, len(mid))).clip(-2.2, 2.2)
    am_ = am_ * QD * (1 - 0.6 * wl[:, 0])  # 흰 털의 어두운 가닥은 털색이 아니라 그늘이다
    # 얼굴의 짧은 털은 뭉치가 지지 않는다. 뭉치마다 밝기를 다르게 하면 표범 무늬처럼 얼룩진다
    long_ = np.linalg.norm(np.diff(pos, axis=1), axis=2).sum(1)
    am_ = am_ * (1 - 0.7 * head * step(0.018, 0.008, long_))
    full = np.clip(full * np.exp(am_ * nz - am_**2 * 0.5)[:, None], 0.004, 1.0)
    face = {
        k: (0.1, 0.35, 1.0)[min(len(p["pt"]["eyes"] or []), 2)]
        for k, p in job.read["photos"].items()
    }
    shade_, one_, plain = (np.float32(job.read[k]) for k in ("shade", "one", "neutral"))
    plain = step(0.50, 0.80, plain) * step(
        0.50, 0.58, shade_
    )  # 어두운 곳에서 찍힌 흰 강아지는 크림색처럼 어두워도 색기가 없다
    solid_ = float(step(0.60, 0.50, shade_) * step(0.88, 0.96, one_) * (1 - plain))
    check()
    full = like_photo.black_ears(full, root, ZH, black_ears, B.EYE)
    full = like_photo.fix_colors(
        full,
        glow(b, full, an),
        Sh,
        root,
        G,
        ZH,
        (raw, ZP, Wn, face),
        float(step(-1.5, 0.8, np.float32(WQ))),
        float(max(step(0.60, 0.66, shade_), plain) * step(0.85, 0.94, one_)),
        float(
            step(0.63, 0.58, shade_)
            * step(0.40, 0.48, shade_)
            * step(0.90, 0.97, one_)
            * (1 - plain)
        ),
        solid_,
        close_all(),
        # 흰 곳이 있는 붉은 강아지(시바견)는 털색 이름의 밝기가 덜 맞는다
        (shade_, float(step(0.90, 0.97, one_))),
        bool(
            WQ > 0
            and (
                (one_ < 0.4 and not SM)
                or (0.30 < shade_ < 0.55 and one_ > 0.92 and job.read["neutral"] > 0.65)
            )
        ),
    )
    check()
    full = same_place.match(
        full,
        glow(b, full, an),
        Sh,
        root,
        G,
        head | ear,
        placed,
        float(step(-1.5, 0.8, np.float32(WQ))),
        (like_photo.lab(raw), ZP.sum(1)),
        solid_ * (1 - two_tone),
        np.float32(B.EYE),
        # 짙은 푸들의 얼굴이 더 어두운 것은 무늬가 아니라 곱슬 털 사이의 그늘이다
        float(
            max(
                step(0.9960, 0.9985, one_),
                (B.style == "curly") * step(0.90, 0.94, one_) * step(0.18, 0.10, shade_),
            )
        ),
        lips=float(step(0.003, 0.009, np.float32(B.P.get("fl", 0.0)))),
        masked=masked,
        close=close_face(),
    )
    check()
    black = (
        step(0.80, 0.87, np.float32(job.read["neutral"]))
        * step(0.92, 0.97, one_)
        * step(0.10, 0.06, shade_)
    )
    full = like_photo.plain_black(full, like_photo.lab(raw), float(black))
    full = like_photo.no_green(full, solid_)
    outside = G[:, 0] * np.sign(root[:, 0]) > 0.25  # 귀 안쪽은 진짜 분홍 살이다
    full = like_photo.no_skin(full, head & ~ear | ear & outside & (B.kind == "drop"))
    full = like_photo.one_hue(
        full,
        solid_ * float(step(0.955, 0.985, one_)) * (1 - two_tone) * (1 - masked),
        SM * float(step(-0.8, -1.4, np.float32(job.read["white"]))),
        ZH[:, like_photo.ZONES.index("목·가슴")],
    )
    views = []
    for k, c in C_.items():
        cam = np.array(c["cam"])
        way = -Ro.from_rotvec(cam[:3]).as_matrix().T @ cam[3:] - B.NOSE
        ahead = np.degrees(np.abs(np.arctan2(way[0], -way[1])))
        if face[k] < 1 or c["sil"] > 0.20 or ahead > 40:
            continue
        i = Wn == k
        chest = ZP[i, like_photo.HEAD] > 0.5
        h, wd = ph[k][1].shape
        jaw = proj(np.array([B.NOSE - [0, 0, 0.035]]), cam, c["f"], wd, h)[0][0]
        views.append((PX[k][chest], like_photo.lab(raw[i][chest]), jaw))
    full = like_photo.white_chest(
        full, pos[:, -2], G, ZH[:, like_photo.HEAD], B.NOSE[2] - 0.035, views
    )
    spotty, flecked, broken = speckled(job)
    freckles = np.zeros((2, len(root)), np.float32)
    for k, c in C_.items() if flecked else ():
        # 얼굴이 크게 찍힌 사진에서는 점을 그 자리 그대로 옮긴다. 점 하나(3mm)가 두세 픽셀은 되어야 한다
        cam = np.array(c["cam"])
        h, wd = ph[k][1].shape
        mm = 0.001 * c["f"] / proj(np.array([B.NOSE]), cam, c["f"], wd, h)[1][0]
        way = nrm(-Ro.from_rotvec(cam[:3]).as_matrix().T @ cam[3:] - root)
        clear = (
            step(0.15, 0.45, np.float32((way * G).sum(1)))
            * float(face[k] > 0)
            * float(step(0.5, 0.9, np.float32(mm)))
            * (head & ~ear)
        )
        on = np.flatnonzero(clear > freckles[1])
        if len(on):
            px = proj(pos[on, -3], cam, c["f"], wd, h)[0]
            bare = step(0.011, 0.015, np.float32(np.linalg.norm(fold(root[on]) - B.EYE, axis=1)))
            bare = bare * step(0.014, 0.018, np.float32(np.linalg.norm(root[on] - B.NOSE, axis=1)))
            freckles[:, on] = like_photo.photo_dots(job.images[k], px, mm) * bare, clear[on]
    patchy = float(step(0.75, 0.55, one_)) * (not broken)
    if patchy > 0.05:
        full = like_photo.lost_patches(
            full,
            glow(b, full, an),
            Sh,
            root,
            ZH,
            root[ID],
            S2,
            like_photo.lab(raw),
            ZP,
            ON,
            patchy,
        )
    guess = not like_photo.sides(job.found) and not broken
    full = like_photo.whole_patches(full, root, ZH, float(guess))
    full = like_photo.dalmatian(full, root, ZH, float(spotty))
    full = like_photo.flecks(full, pos[:, -3], ZH, float(flecked), float(not SM), freckles)
    q_ = fold(root)
    to_nose = np.linalg.norm(q_ - np.float32(B.NOSE), axis=1)
    long_ = np.linalg.norm(np.float32(B.NOSE) - np.float32(B.EYE))
    near = step(max(0.95 * long_, 0.048), max(0.60 * long_, 0.032), to_nose)
    near = near * step(0.3, 0.6, P_["muzzle"])
    lower = rig_jaw(B, q_) & (P_["muzzle"] > 0.5)
    near = np.maximum(near, always * lower)  # 늘 검은 주둥이는 턱까지 검다
    full = like_photo.black_muzzle(full, near, ZH[:, 0] > 0.6, masked, always, q_)
    if n and B.kind != "prick":
        full = like_photo.dark_ear(full, P_["ear"])
    # 멀은 흰 얼굴에 귀만 거뭇한 것이 그늘이 아니라 털 색이다(회색 얼룩 보더콜리의 귀가 하얘졌다)
    if B.kind in ("prick", "semi") and merle < 0.5:
        far = np.linalg.norm(q_ - np.float32(B.EAR_AT), axis=1)
        side = P_["ear"] + P_["skull"] + P_["neck"] > 0.5
        for r in (0.026, 0.046):
            ring = side & (far > r + 0.004) & (far < 1.5 * r + 0.012)
            full = like_photo.lone_dark(full, side & (far < r), ring)
        # 귀 밑의 그늘을 걷어 낸 흰 귀에 끝만 조금 거뭇하게 남은 것도 같은 그늘이다. 귀가 거의 다 짙으면 진짜 무늬다
        tip, rest = (P_["ear"] > 0.5) & (far > 0.030), side & (far > 0.030) & (far < 0.075)
        dark = like_photo.lab(full[tip])[:, 0] < np.median(like_photo.lab(full[rest])[:, 0]) - 14
        if tip.any() and dark.mean() < 0.4:
            full = like_photo.lone_dark(full, tip, side & (far < 0.050) & ~tip)
    # 얼굴이 작게 찍힐수록 턱과 가슴이 안 갈린다. 턱 한 토막(12mm)이 몇 픽셀인지로 본다
    tall = [
        0.012 * c["f"] / proj(np.array([B.NOSE]), np.array(c["cam"]), c["f"], 2, 2)[1][0]
        for c in C_.values()
    ]
    blurry = float(step(9, 5, np.float32(max(tall, default=9))))
    say("턱의 크기", np.round(tall, 1))
    if B.P["lam"] < 0.5:
        lips = (P_["muzzle"] > 0.5) & ~lower & (q_[:, 2] < B.NOSE[2] - 0.004)
        full = like_photo.chin(full, lower, lips, P_["neck"] > 0.6, blurry)
    marks = like_photo.tan_points(like_photo.lab(raw), ZP, Wn) if SM else like_photo.NO_MARKS
    full = like_photo.bright_tan(
        full,
        glow(b, full, an),
        Sh,
        like_photo.lab(raw),
        ZP.sum(1),
        Wn,
        max(black_coat(job.read), marks[0]),
    )
    full = like_photo.brow_dots(
        full,
        fold(pos[:, pos.shape[1] // 2]),
        np.float32(B.EYE),
        ZH[:, 0] > 0.5,
        ZH[:, 1] + ZH[:, 2] > 0.5,
        ZH[:, 8] + ZH[:, 9] > 0.5,
        placed,
        marks[0],
    )
    full = like_photo.black_and_tan(full, glow(b, full, an), Sh, pos[:, -2], G, ZH, B.NOSE, marks)
    full = like_photo.body_like_head(
        full,
        glow(b, full, an),
        Sh,
        ZH,
        ZP,
        solid_ * float(step(0.955, 0.985, one_)) * (1 - two_tone) * (1 - masked),
    )
    if B.PUFF and B.RINGS:
        full = like_photo.faded_body(
            full,
            glow(b, full, an),
            Sh,
            ZH,
            float(step(0.80, 0.92, one_)) * (1 - two_tone),
        )
    full = like_photo.show_black(full, glow(b, full, an), Sh)
    full = same_place.relief(
        full, glow(b, full, an), Sh, root, G, head & ~ear, placed, solid_ * (1 - two_tone)
    )
    plain = float(step(0.70, 0.84, one_)) * (1 - masked)
    full = like_photo.lone_throat(like_photo.lone_nape(full, root, ZH, plain), ZH, plain)
    top = job.read["breeds"][0][0]
    fat = B.P.get("fat", 0.0) * (1 - masked)
    lips_ = only(P_["muzzle"] > 0.3, B.lip_rim)
    full = like_photo.lip_blot(full, ZH, lips_, max(fat, float(top in PALE_MUZZLE)))
    full = like_photo.cream(full, ZH, lips_, max(fat, solid_ * (top in NEVER_WHITE)))
    if V["coat"]["type"] == "wavy" and not B.ROUND:
        one = solid_ * (1 - two_tone) * (1 - masked)
        full = like_photo.even_face(full, ZH, only(P_["muzzle"] > 0.3, B.lip_rim), one)
        full = like_photo.one_hue(full, one, 0.0, ZH[:, like_photo.ZONES.index("목·가슴")])
        full = like_photo.lock_shade(
            full, root, pos[:, -2], one * ZH[:, like_photo.ZONES.index("목·가슴")]
        )
    if B.PUFF and B.RINGS:
        full = like_photo.plain_face(
            full, ZH, float(step(0.80, 0.92, one_)) * (1 - two_tone) * (1 - masked)
        )
        # 길게 부풀린 머리의 가닥은 살이 아니라 겉에서 나눈다
        far = (length(pos[:, -1] - root) > 0.030) & (np.maximum(hd, P_["ear"]) > 0.5)
        full = like_photo.curl_shade(
            full,
            np.where(far[:, None], pos[:, -2], root),
            1 - 0.55 * np.maximum(hd, P_["ear"]) * ~far,
        )
    # 주름의 골은 털끼리 빛을 주고받아 회색이 아니라 짙은 갈색으로 어두워진다
    # 새까만 털의 골은 그대로 검다
    warm = step(0.10, 0.35, 1 - full.min(1) / np.maximum(full.max(1), 1e-4))[:, None]
    full = full * (1 - B.furrow(where())[:, None] * (1 + warm * np.array([-0.10, 0, 0.10])))
    if B.kind == "drop":
        skull = (P_["skull"] > 0.6) & (root[:, 1] < -0.17)
        full = like_photo.ear_color(full, glow(b, full, an), P_["ear"], skull, ear_color())
        if B.FRINGED:
            full = like_photo.ear_locks(full, root, P_["ear"], skull, B.P["eh"], B.P["el"]).astype(
                full.dtype
            )
        under = like_photo.ear_shade(
            pos[:, -3], P_["ear"] > 0.5, P_["skull"] + P_["neck"] + P_["muzzle"] > 0.5
        )
        full = full * (1 - (0.30 if SM else 0.50) * under[:, None])
    # 사진의 색에 맞추는 동안 사진 속 귀가 걸린 관자놀이가 도로 검어지고, 귀에는 둘레의 색이 묻는다
    full = like_photo.black_ears(full, root, ZH, black_ears, B.EYE)
    lr = only(P_["muzzle"] > 0.3, B.lip_rim)[:, None]
    full = full * (1 - 0.72 * lr) + 0.004 * lr  # 처진 윗입술의 어두운 끝선
    say(
        {
            p: (ENC(np.median(full[P_[p] > 0.6], 0)) * 255).round().astype(int).tolist()
            for p in PARTS
            if (P_[p] > 0.6).sum() > 50
        }
    )
    if B.PUFF:  # 둥글게 깎은 주둥이는 털에 덮여 입이 안 보인다. 다문 입의 선을 털에 그린다
        near = np.flatnonzero(P_["muzzle"] > 0.3)
        pale = step(0.25, 0.60, full[near].mean(1))
        full[near] *= 1 - (0.8 - 0.15 * pale)[:, None] * B.mouth_line(fold(pos[near, -3]))[:, None]
        if B.RINGS:  # 온통 말린 털이라 주둥이와 볼이 한 덩어리로 보이고 코만 떠 보인다. 그 사이를 어둡게, 주둥이는 밝게
            at = B.placed(pos[:, -3]) if B.SHAPE else pos[:, -3]
            full *= 1 - 0.38 * (hd * B.snout_edge(at))[:, None]
            full[near] *= 1.10
            full = np.clip(full, 0, 1)
    # 눈꼬리와 눈앞머리의 검은 테(body._lids)를 덮은 털도 같은 색이어야 끝이 깨져 보이지 않는다
    close = np.flatnonzero(length(fold(root) - B.EYE) < 2.2 * B.EYE_R)
    tip = lid_corner(fold(pos[close, pos.shape[1] // 2])) * (0.4 if B.VEIL else 1)
    full[close] += (np.array([0.012, 0.009, 0.009]) - full[close]) * tip[:, None]
    c4 = b.arr("col").reshape(-1, 4).copy()
    c4[:, :3] = np.clip(np.sqrt(full) * 255 + 0.5, 0, 255)
    b.put("col", c4)
    r4 = b.arr("root").reshape(-1, 4).copy()
    bound = {"smooth": (0.9, 1.15), "curly": (0.65, 1.3)}.get(V["coat"]["type"], (0.45, 1.6))
    b.h["breed"]["ratios"] = measured()
    b.head()
    longer = like_photo.fluff(b, root, pos, ZH, cells()[-1], Wn, job.found, bound)
    if B.PUFF:  # 둥글게 다듬어 심은 머리는 여기서 더 길게 하지 않는다
        longer = np.where(head | ear, np.minimum(longer, 1.04), longer)
    r4[:, 3] = np.clip(r4[:, 3] * longer, 0, 65535)
    b.put("root", r4)
    pt = b.arr("pts").reshape(len(ao), -1)
    b.put(
        "pts", (pt & 0x7FFFFFF) | (np.clip(np.round(an / 0.62 * 31), 0, 31).astype(np.uint32) << 27)
    )
    sc = b.arr("sCol").reshape(-1, 4).copy()
    d, i, wS = close_skin()
    iE = list(PARTS).index("ear")
    sh_ = step(0.0140, 0.0085, sl[i].mean(1))[:, None] * (P_["ear"][i].mean(1) < 0.4)[:, None]
    near = ((sc[:, :3].mean(1) > 95) | ((wS[:, 4] + wS[:, 5] < 0.5) & (sp[:, 2] > 0.016))) & (
        d[:, 0] < np.where(wS[:, 4] + wS[:, 5] > 0.5, 0.03, 0.008)
    )
    sc[near, :3] = np.clip(
        np.sqrt(
            full[i[near]].mean(1)
            * (
                (0.86 + 0.12 * step(0.18, 0.60, full[i[near]].mean(1) @ LUM)[:, None])
                if SM
                else (0.82 + 0.14 * step(0.08, 0.35, full[i[near]].mean(1) @ LUM)[:, None])
                * (1 - 0.16 * sh_[near] * step(0.75, 0.35, full[i[near]].mean(1) @ LUM)[:, None])
            )
        )
        * 255,
        0,
        255,
    )
    lp = (
        (B.HUSH > 0)
        & ~near
        & (sc[:, :3].mean(1) <= 95)
        & (d[:, 0] < 0.0050)
        & (wS[:, list(PARTS).index("muzzle")] > 0.5)
        & (sp[:, 2] < B.NOSE[2] - 0.010)
    )
    sc[lp, :3] = np.clip(np.sqrt(full[i[lp]].mean(1) * 0.42) * 255, 0, 255)
    ie = (wS[:, iE] > 0.5) & ~near
    pk = np.array([0.62, 0.40, 0.36])
    ec_ = full[i[ie]].mean(1)
    sc[ie, :3] = np.clip(
        np.sqrt(
            (ec_ * 0.95 + pk * (0.10 + 0.90 * (ec_ @ LUM))[:, None] * 0.16)
            * (1 + 0.10 * step(0.35, 0.75, ec_ @ LUM))[:, None]
        )
        * 255,
        0,
        255,
    )
    ev = wS[:, iE] > 0.5
    if B.style in ("smooth", "dense") and B.kind in ("prick", "semi") and ev.any():
        # 선 귀의 속은 분홍 살이다. 짧은 털 강아지는 털도 거의 없다
        inner = (0.88 - 0.6 * B.P.get("fat", 0.0)) * step(
            -0.05, -0.45, B.ear_back(Ctx(B, sp[ev], sn[ev]))
        )[:, None]
        lum = (full[i[ev]].mean(1) @ LUM).astype(np.float32)
        pink = pk * (0.30 + 0.95 * step(0.04, 0.45, lum))[:, None]
        pink = pink + 0.10 * step(0.35, 0.70, lum)[:, None]
        sc[ev, :3] = np.sqrt((sc[ev, :3] / 255) ** 2 * (1 - inner) + pink * inner) * 255
    le = (sc[ev, :3].mean(1) / 255) ** 2
    sc[ev, 3] = np.clip(
        sc[ev, 3]
        + (238 - sc[ev, 3].astype(float)).clip(0) * step(0.25, 0.6, le.astype(np.float32)),
        0,
        255,
    )
    nv = ~ev & near
    le = (sc[nv, :3].mean(1) / 255) ** 2
    sc[nv, 3] = np.clip(
        sc[nv, 3]
        + (228 - sc[nv, 3].astype(float)).clip(0) * 0.75 * step(0.28, 0.62, le.astype(np.float32)),
        0,
        255,
    )
    if (
        SM or B.RINGS or B.FLUFFY or V["coat"]["type"] == "wavy"
    ):  # 말린 털은 동글게 뭉쳐 그 사이로 살이 보인다
        # 화면은 살을 털보다 어둡게 그린다. 매끈한 털은 사이사이로 살이 보이므로, 그만큼 밝혀 두어야 검은 점이 박힌 것처럼 보이지 않는다
        le = (sc[nv, :3].mean(1) / 255) ** 2
        more = (1.12 + 0.13 * step(0.55, 0.85, le)).clip(
            max=np.maximum(255 / sc[nv, :3].max(1).clip(1), 1)
        )  # 붉은 빛만 넘쳐 잘리면 금빛 살이 풀빛이 된다
        sc[nv, :3] = np.clip(sc[nv, :3] * more[:, None], 0, 255)
        sc[nv, 3] = np.maximum(sc[nv, 3], 245)
    de = eye_gap(fold(sp.astype(np.float32)))
    ln = step(B.EYE_R + B.EYE_RIM + 0.0004, B.EYE_R + B.EYE_RIM - 0.0004, de)[:, None]
    sc[:, :3] = np.clip(sc[:, :3] * (1 - ln) + np.array([34, 27, 26]) * ln, 0, 255)
    b.put("sCol", sc)
    return b.pack()  # 눈 둘레의 검은 테
