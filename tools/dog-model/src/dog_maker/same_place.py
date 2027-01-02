"""얼굴과 귀의 자리마다, 만든 3D의 색을 사진의 바로 그 자리 색과 견줘 크게 다른 곳을 고친다.
칠하는 동안 그늘, 혀, 비친 배경을 지우는 단계가 여럿이라 진짜 무늬(복서의 검은 입술, 페키니즈의 검은 얼굴)까지 지워질 때가 있다.
마지막에 사진과 다시 견줘야 그런 곳이 남지 않는다."""

import logging

import numpy as np

from . import fast
from .like_photo import (
    HIDDEN,
    KEY,
    burnt,
    fur_only,
    hair_color,
    lab,
    middle,
    not_red,
    on_screen,
    tan_marks,
    unlab,
)
from .shape import nearest, step

log = logging.getLogger(__name__)
WIDE = 0.0045  # 이만한 둘레의 평균 색끼리 견준다. 얼굴 맞추기가 2~3mm쯤은 어긋난다
SHADE = 11  # 밝기가 얼굴에서 천천히 바뀌는 것은 이만큼까지 빛으로 본다


def neighbors(root, normal, face):
    """match가 둘레와 반대쪽을 볼 때 쓰는 것. 찾는 데 오래 걸려서 한 번만 찾아 around에 여러 번 쓴다
    → (얼굴과 귀의 털마다의 자리, 그 가운데 고른 1만2천 올의 번호, 고른 것 중 가까운 60올의 (거리, 번호), 반대쪽 얼굴에서 가까운 60올)"""
    here = np.c_[root[face], normal[face] * 0.006].astype(np.float32)
    few = np.random.default_rng(3).permutation(len(here))[:12000]
    flip = np.float32([-1, 1, 1, -1, 1, 1])
    return here, few, nearest(here[few], here, 60), nearest(here[few] * flip, here, 60)


def around(close, value, weight, wide, k=24):
    """자리마다 둘레 wide 안의 value 평균과, 거기 있는 weight의 양(0~1쯤). close: neighbors의 답"""
    far, near = close[0][:, :k], close[1][:, :k]
    fade = np.exp(-((far / wide) ** 2))
    share = fade * weight[near]
    total = share.sum(1)
    mean = fast.blend(value, near, share) / np.maximum(total, 1e-6)[:, None]
    return mean, total / np.maximum(fade.sum(1), 1e-6)


def smooth_light(gap, weight, normal, dim=0.0):
    """얼굴의 방향에 따라 천천히 바뀌는 밝기 차이. 사진과 3D의 빛이 다른 것이라 털 색으로 고치지 않는다.
    dim: 얼굴 전체가 이만큼까지 더 어두워도 빛으로 본다"""
    X = np.c_[np.ones(len(normal)), normal]
    w = weight.copy()
    hold = np.diag([0, 1, 1, 1]) * 0.05 * weight.sum()
    for _ in range(8):
        a = np.linalg.solve(X.T @ (X * w[:, None]) + hold + 1e-6 * np.eye(4), X.T @ (gap * w))
        w = weight / (1 + ((gap - X @ a) / 10) ** 2)
    return np.clip(a, [-SHADE - dim, -SHADE, -SHADE, -SHADE], SHADE)


def same_fur(a, b):
    """두 색이 빛만 다른 같은 털인 정도(0~1). 그늘과 햇빛은 세 색을 비슷한 비율로 바꾼다. 시바견의 흰 볼과 퍼그의 검은 주둥이는
    색의 비율부터 다르거나 밝기가 훨씬 크게 다르다"""
    x, y = (np.log(unlab(np.maximum(c, [1, -99, -99])) + 0.004) for c in (a, b))
    tint = np.abs((x - x[..., 1:2]) - (y - y[..., 1:2])).max(-1)
    tint = tint * step(
        6, 16, np.minimum(a[..., 0], b[..., 0])
    )  # 아주 어두우면 색의 비율을 알 수 없다
    far = np.abs(a[..., 0] - b[..., 0])
    return step(0.55, 0.42, np.float32(tint)) * step(34, 24, np.float32(far))


def spread_out(close, move, sure):
    """본 자리의 고칠 만큼을 털마다 잇는다. 코와 눈 바로 둘레처럼 견주지 못한 좁은 틈은 조금 넓은 둘레에서 잇는다"""
    near, seen = around(close, move, sure + 1e-4, 0.0035)
    wide, much = around(close, move, sure + 1e-4, 0.0090, 60)
    k = step(0.03, 0.15, np.float32(seen))[:, None]
    return near * k + wide * (1 - k) * step(0.02, 0.10, np.float32(much))[:, None], np.maximum(
        seen, 0.5 * much
    )


def lip_sides(root, normal, photos, eye):
    """정면 사진마다 (털의 색, 처진 입술의 옆 가장자리인 정도). 카메라가 비껴 봐서 보통은 색을 안 믿는 자리지만, 뒤에 배경이 아니라
    그 강아지의 볼과 목이 있어서 색이 크게 틀리지 않는다. 안 믿기만 하면 복서의 검은 입술 옆이 하얗게 남는다"""
    muzzle = step(-0.022, -0.030, root[:, 2] - eye[2]) * step(0.0, -0.010, root[:, 1] - eye[1])
    side = (
        muzzle * step(0.45, 0.70, np.abs(normal[:, 0])) * step(-0.095, -0.080, root[:, 2] - eye[2])
    )
    for color, weight, facing in photos:
        few = facing > 0.3
        if few.sum() < 300:
            continue
        look = np.linalg.lstsq(normal[few], facing[few], rcond=None)[0]
        look /= max(np.linalg.norm(look), 1e-6)
        front = float(step(0.80, 0.92, np.float32(-look[1])))
        yield lab(color), front * side * step(-0.20, 0.0, normal @ look)


def match(
    full,
    light,
    shine,
    root,
    normal,
    face,
    photos,
    white,
    cells,
    solid=0.0,
    eye=None,
    pure=0.0,
    lips=0.0,
    masked=0.0,
    close=None,
):
    """full: 털 색, light·shine: 화면에서 받는 빛과 윤기, face: 얼굴과 귀의 털인지,
    photos: 사진마다 (털마다 사진에서 본 색, 그 자리가 잘 보이는 정도, 겉면이 카메라를 보는 정도), white: 흰 털이 있는 정도(0~1), solid: 흰색이 아닌 한 가지 색 강아지인 정도, eye: 눈의 자리,
    pure: 무늬가 전혀 없다고 볼 수 있는 정도, lips: 입술이 처진 정도(0~1),
    masked: 주둥이가 검은 품종인 정도(0~1),
    cells: 사진 칸의 (색, 무게), close: 미리 구해 둔 neighbors의 답 → 고친 털 색"""
    at = np.flatnonzero(face)
    if not photos or len(at) < 500:
        return full
    light, shine = light[at], shine[at, None] * KEY
    made = lab(on_screen(full[at] * light + shine)) + [HIDDEN, 0, 0]
    here, few, close, close_twin = close or neighbors(root, normal, face)
    ones = np.ones(len(few))
    close_few, twin_few = ([x[few] for x in pair] for pair in (close, close_twin))
    calm, _ = around(close_few, made[few], ones, WIDE)
    # 주둥이가 검은 품종의 주둥이. 앞을 보는 자리라서, 그대로 두면 검은 털이 앞에서 진 그늘로 계산된다
    low = np.zeros(len(few), bool)
    if masked > 0.3 and eye is not None:
        low = (here[few, 1] < eye[1] - 0.004) & (here[few, 2] < eye[2] - 0.004)
    warm = solid * (1 - white)  # 흰 털이 없는 한 가지 색 강아지인 정도
    gaps, sure, rise, whole = [], [], [], []
    for color, weight, facing in photos:
        w = weight[at][few]
        if w.sum() < 150:
            continue
        light_ = color[at][few]
        shown = burnt(light_, fur_only(lab(light_), warm), w, warm)
        shown, much = around(close_few, shown, w, WIDE)
        w = w * much
        gap = shown - calm
        # 거의 다 흰 얼굴이 사진 한 장에서만 온통 어두우면 창문을 등지고 찍은 것이다
        snow = float((w * (calm[:, 0] > 74)).sum() / w.sum())
        dim = 45 * white * float(step(0.60, 0.85, np.float32(snow)))
        a = smooth_light(gap[:, 0], w * ~low, normal[at][few], dim)
        log.debug(
            "사진의 얼굴 %s 3D의 얼굴 %s 빛 %s",
            *(np.median(c[w > 0.3 * w.max()], 0).round().tolist() for c in (shown, calm)),
            a.round(1).tolist(),
        )
        # 금빛 얼굴이 사진보다 온통 어두우면 빛이 아니라 색이 어둡게 칠해진 것이다. 붉은 털은 햇빛에 원래보다 밝게 찍힌다
        tone = middle(shown, w)
        gold = step(14, 22, np.hypot(*tone[1:])) * step(0.62, 0.50, tone[1] / max(tone[2], 1))
        rise.append(0.7 * max(a[0], 0) * float(gold * step(72, 62, tone[0])))
        whole.append(a[0] * float(step(14, 22, np.hypot(*tone[1:])) * step(72, 62, tone[0])))
        # 검은 얼굴이 사진보다 온통 밝으면 회색 강아지가 된다
        usual = np.float32(np.median(calm[:, 0]))
        rise[-1] += 0.7 * min(a[0], 0) * float(step(54, 46, usual) * step(24, 36, usual))
        lit = np.c_[np.ones(len(few)), normal[at][few]] @ a
        lit[low] = a[0]
        gap[:, 0] -= lit
        shown[:, 0] -= np.minimum(lit, 0) * float(dim > 0)
        # 흰 강아지가 사진 한 장에서만 온통 누렇거나 푸르면 털 색이 아니라 그 사진의 조명이다
        sunny = white * step(20, 13, np.float32(np.hypot(*middle(shown, w)[1:])))
        gap[:, 1:] -= sunny * middle(gap, w)[1:]
        # 흰 털이 조금 어두운 것은 그늘이다. 무늬라면 훨씬 어둡거나 색기가 있다. 카메라를 바로 보는 자리에는 그늘이 잘 안 진다
        tint = np.hypot(shown[:, 1], shown[:, 2])
        shade = white * step(62, 74, calm[:, 0]) * step(46, 58, shown[:, 0]) * step(20, 12, tint)
        open_ = step(0.55, 0.80, np.float32(facing[at][few])) * step(-0.5, -0.2, normal[at][few, 2])
        shade = shade * (1 - 0.85 * open_ * step(14, 24, np.float32(-gap[:, 0])))
        if (
            eye is not None
        ):  # 둘레가 하얀데 눈가만 색기 없이 어두우면 눈구멍의 그늘이다. 무늬라면 눈가보다 넓다
            away = np.linalg.norm(here[few, :3] - eye, axis=1)
            ring = (away > 0.020) & (away < 0.034) & (w > 0.2)
            if ring.sum() > 20:
                pale = step(56, 70, np.float32(np.percentile(shown[ring, 0], 25)))
                near = step(0.022, 0.014, np.float32(away))
                socket = white * pale * step(20, 12, tint) * near
                shade = np.maximum(shade, 0.85 * socket)
                shade = np.maximum(shade, 0.75 * near * float(step(0.15, 0.40, np.float32(solid))))
        # 한 가지 색 강아지의 얼굴이 군데군데 어두운 것도 그늘이다
        shade = np.maximum(shade, 0.8 * solid * np.maximum(same_fur(shown, calm), pure))
        gap[:, 0] = np.where(gap[:, 0] < 0, gap[:, 0] * (1 - shade), gap[:, 0])
        gaps.append(gap)
        sure.append(w)
    if not gaps:
        return full
    gaps, sure = np.stack(gaps), np.stack(sure)
    size = np.linalg.norm(gaps * [0.8, 1, 1], axis=2)
    # 여러 사진이 서로 다르게 말하면 지금 색에 가장 가까운 쪽을 믿는다. 그늘과 어긋남은 사진마다 다르고 무늬는 같다
    good = sure > np.maximum(0.45 * sure.max(0), 0.05)
    pick = np.where(good, size, 1e9).argmin(0)
    if (
        low.any()
    ):  # 검은 주둥이는 가장 검게 찍힌 사진을 믿는다. 옅게 찍힌 쪽은 번쩍인 빛이다(말리노이즈)
        darkest = np.where(good, gaps[:, :, 0], 1e9).argmin(0)
        pick = np.where(low & (np.where(good, gaps[:, :, 0], 0).min(0) < -6), darkest, pick)
    each = np.arange(len(few))
    gap, size, sure = gaps[pick, each], size[pick, each], np.where(good.any(0), sure.max(0), 0)
    much = np.where(low, step(3, 10, np.float32(size)), step(7, 17, np.float32(size)))
    much = much * step(0.10, 0.40, np.float32(sure))
    before = float((size * sure).sum() / max(sure.sum(), 1e-6))
    # 사진에 안 보인 자리는 반대쪽 얼굴이 고친 만큼 고친다
    move, seen = spread_out(close, gap * much[:, None], sure)
    twin, there = spread_out(close_twin, gap * much[:, None], sure)
    k = (step(0.25, 0.05, np.float32(seen)) * step(0.05, 0.25, np.float32(there)))[:, None]
    if low.any():  # 검은 주둥이는 두 쪽이 같다. 한쪽만 검게 보였으면 반대쪽도 그만큼 검게 한다
        both = (here[:, 1] < eye[1] - 0.004) & (here[:, 2] < eye[2] - 0.004)
        darker = step(2, 8, np.float32(move[:, 0] - twin[:, 0])) * step(0.05, 0.25, there)
        k = np.where(both[:, None], np.maximum(k, darker[:, None]), k)
    move = move * (1 - k) + twin * k
    if (
        eye is not None and lips > 0
    ):  # 처진 입술의 옆 가장자리. 다른 사진에서도 못 봤으면 정면 사진에 비껴 찍힌 색을 따른다
        own, _ = around(close, sure[:, None], ones, 0.003)
        for color, how in lip_sides(
            root[at], normal[at], [[x[at] for x in p] for p in photos], eye
        ):
            apart = color[few] - (made + move)[few]
            off, much = around(close, apart, how[few], 0.008, 60)
            twin, also = around(close_twin, apart, how[few], 0.008, 60)
            # 한쪽만 검으면 입술이 아니라 숙인 얼굴 뒤로 보이는 바닥이다. 밝은 쪽으로는 안 고친다. 벌린 입의 이빨과 혀가 비친다
            dark = np.float32(np.maximum(off[:, 0], twin[:, 0]))
            near = step(0.03, 0.12, np.float32(np.minimum(much, also)))
            k = 0.9 * lips * step(-10, -22, dark) * step(0.35, 0.10, own[:, 0]) * near
            move += off * k[:, None]
    log.debug(
        "자리마다 견준 색 차이 %.1f, 고친 털 %.2f, 얼굴 전체 %s",
        before,
        float((np.abs(move).max(1) > 5).mean()),
        np.round(rise, 1).tolist(),
    )
    # 붉은 털(주황 포메라니안)도 사진마다 모두 3D보다 밝으면 햇빛 탓이 아니다
    every = 0.8 * min(whole) if len(whole) > 1 else 0.0
    move[:, 0] += max(np.median(rise), every) if every > 0 else np.median(rise)
    move += tan_marks(made + move, np.ones(len(at)), *cells) - (made + move)
    if (
        white > 0.05
    ):  # 흰 얼굴의 한쪽만 색기 없이 회색이면 무늬가 아니라 창가에서 진 그늘이다. 진짜 무늬는 더 검거나 갈색이다
        now, _ = around(close_few, (made + move)[few], ones, 2 * WIDE)
        other, near = around(twin_few, now, ones, 2 * WIDE)
        grey = step(20, 13, np.hypot(now[:, 1], now[:, 2])) * step(30, 42, now[:, 0])
        lift = np.maximum(other - now, [0, -99, -99]) * [1, 0, 0]
        lift *= (white * grey * step(62, 74, other[:, 0]) * step(6, 14, lift[:, 0]))[:, None]
        if eye is not None:  # 흰 주둥이의 한쪽만 연한 주황이나 분홍이면 내민 혀가 비친 것이다
            pink = step(48, 58, now[:, 0]) * step(1.5, 3.5, now[:, 1] - other[:, 1])
            pink *= step(-0.030, -0.045, here[few, 2] - eye[2]) * step(62, 74, other[:, 0])
            pink *= step(12, 7, np.hypot(other[:, 1], other[:, 2]))
            lift += (other - (made + move)[few]) * (white * pink)[:, None]
        move += around(close, lift * (near > 0.2)[:, None], ones, WIDE)[0]
    if solid > 0.05:
        # 한 가지 색 강아지: 얼굴 안의 큰 얼룩은 햇빛과 그늘이다. 얼굴의 가운데 색으로 고르게 한다
        now, _ = around(close_few, (made + move)[few], ones, 2 * WIDE, 40)
        goal = np.median(now, 0)
        # 짙은 털의 얼굴은 햇빛이 아니라 그늘 때문에 얼룩진다. 밝은 쪽이 진짜 털 색이다
        deep = float(step(42, 32, goal[0]))
        lit = now[now[:, 0] > goal[0]]
        goal += deep * (np.r_[np.median(lit[:, 0]), np.percentile(lit[:, 1:], 65, 0)] - goal)
        even = goal - now
        if eye is not None:
            # 햇빛은 위에서 온다. 눈보다 아래가 두 쪽 다 밝으면(골든 리트리버의 옅은 주둥이, 포메라니안의 볼) 털 색이다
            twin, _ = around(twin_few, now, ones, 2 * WIDE)
            pale = step(1, 8, np.minimum(now[:, 0], twin[:, 0]) - goal[0])
            pale *= step(0.0, -0.015, here[few, 2] - eye[2])
            even *= (1 - (1 - pure) * pale)[:, None]
        down = 0.55 + 0.35 * pure * (1 - deep)
        even[:, 0] *= np.where(even[:, 0] > 0, 0.75 + 0.10 * deep, down)
        even[:, 1:] *= 0.5 + 0.4 * pure
        even *= np.maximum(same_fur(now, goal), pure)[:, None]
        move += solid * around(close, even, ones, WIDE)[0]
    fix = np.flatnonzero(np.abs(move).max(1) > 0.5)
    goal = fur_only(
        np.clip(made + move, [HIDDEN + 1, -128, -128], [98 + HIDDEN, 127, 127])[fix], warm
    )
    goal = not_red(goal)
    out = full.copy()
    out[at[fix]] = np.clip(
        hair_color(unlab(goal - [HIDDEN, 0, 0]), light[fix], shine[fix]), 0.003, 1
    )
    return out


def relief(full, light, shine, root, normal, face, photos, solid, close=None):
    """한 가지 색 강아지의 얼굴 굴곡. 눈구멍, 이마에서 콧등으로 꺾이는 자리, 주둥이 옆은 사진에서 조금 어둡고 콧등과 볼은 밝다.
    이 밝고 어두움은 털 색이 아니라 그늘이지만, 고르게 다 지우면 3D의 빛만으로는 얼굴이 밋밋한 공처럼 보인다.
    두 쪽이 똑같이 밝거나 어두운 만큼만 되돌린다. 한쪽만 어두운 것은 그날의 햇빛이다. photos, close: match와 같다"""
    at = np.flatnonzero(face)
    if solid < 0.05 or not photos or len(at) < 500:
        return full
    light, shine = light[at], shine[at, None] * KEY
    made = lab(on_screen(full[at] * light + shine))
    _, few, close, close_twin = close or neighbors(root, normal, face)
    ones, way = np.ones(len(few)), normal[at][few]
    close_few, twin_few = ([x[few] for x in pair] for pair in (close, close_twin))

    def bumps(value, weight):
        """넓게 바뀌는 밝기를 빼고 두 쪽을 평균한 굴곡"""
        value = value - np.c_[ones, way] @ smooth_light(value - 50, weight, way, 60) - 50
        other, there = around(twin_few, value[:, None], weight + 1e-4, WIDE)
        sure = weight + there
        return (value * weight + other[:, 0] * there) / np.maximum(sure, 1e-4), sure

    total, much = np.zeros(len(few)), np.full(len(few), 1e-4)
    for color, weight, _ in photos:
        w = weight[at][few]
        if w.sum() < 150:
            continue
        seen, near = around(close_few, lab(color[at][few])[:, :1], w, WIDE)
        bump, sure = bumps(seen[:, 0], w * near)
        total += bump * sure
        much += sure
    now, _ = around(close_few, made[few, :1], ones, WIDE)
    gap = np.clip(total / much - bumps(now[:, 0], ones)[0], -18, 9)
    gap = gap * step(0.10, 0.40, np.float32(much)) * 0.85 * solid
    log.debug("얼굴 굴곡 %s", np.percentile(gap, [5, 25, 50, 75, 95]).round(1).tolist())
    move = around(close, gap[:, None], ones, WIDE)[0][:, 0]
    fix = np.flatnonzero(np.abs(move) > 0.5)
    goal = made[fix]
    goal[:, 1:] *= np.clip((goal[:, 0] + move[fix]) / np.maximum(goal[:, 0], 1), 0.6, 1.1)[:, None]
    goal[:, 0] = np.clip(goal[:, 0] + move[fix], 1, 97)
    out = full.copy()
    out[at[fix]] = np.clip(hair_color(unlab(goal), light[fix], shine[fix]), 0.003, 1)
    return out
