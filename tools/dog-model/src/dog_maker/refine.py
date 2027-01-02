"""맞춘 얼굴 위에 사진에서 잰 눈과 코의 크기, 얼굴 둘레 털(갈기, 볼 털) 두께를 더하고, 짧은 털은 실제 몸 크기에 맞춰 줄인다."""

import numpy as np

from . import anydog, eyes, head_shape, nose, shape
from . import ndimage as nd
from .cam import Ro, proj
from .shape import fold, step

LEGS = ((7, 9), (8, 10))  # 관절 번호: 앞다리의 팔꿈치와 발목
FLAT_FACE = -0.2600  # 코가 이보다 뒤에 있으면(m) 납작한 얼굴이다
BIG = (
    0.072  # 머리 공의 두께 한계(m). 털끝은 성겨서 화면에서는 7mm쯤 작게 보이므로 그만큼 크게 깎는다
)
USUAL_LEG, LEG_SKIN = 0.066, 0.026  # 둥글게 다듬은 강아지의 앞다리 굵기, 그 속의 살(m)
GAP = 1.16  # 눈알은 비스듬히 바깥을 봐서, 사진에 보이는 두 눈동자 사이는 눈알 가운데 사이보다 이만큼 멀다


def ear_fluff(thick, ball):
    """처진 귀의 털이 부푼 두께를 귀뿌리부터 귀 끝 아래까지 네 칸으로. thick: 정면 사진에서 잰 값(못 잰 칸은 nan)
    귀뿌리에서 잰 두께에는 정수리에서 흘러내린 머리털이 섞여 있다(말티즈, 말티푸). 그대로 부풀리면 귀가 정수리보다 높은
    양 갈래 머리가 된다. ball: 머리와 귀를 한 공으로 깎은 강아지(푸들, 비숑)는 귀뿌리도 부푼다"""
    at, ok = np.arange(4), np.isfinite(thick)
    if ok.sum() < 2:
        return None
    most = (0.028,) * 4 if ball else (0.009, 0.018, 0.028, 0.028)
    return [round(float(x), 4) for x in np.clip(np.interp(at, at[ok], thick[ok]), 0, most)]


def outline(job, V, C):
    """얼굴 둘레가 머리 살에서 얼마나 떨어져 있는지(m, 모형 크기)"""
    B = anydog.Any().load(V)
    B.trim = None  # 속털만큼 살을 붙이기 전의 머리에서 잰다
    shape.B = B
    out = []
    for k, c in C.items():
        z = job.found[k].mask
        z = nd.binary_opening(nd.binary_fill_holes(z), iterations=2)
        e = z & ~nd.binary_erosion(z)
        y, x = np.nonzero(e)
        ok = (x > 3) & (y > 3) & (x < z.shape[1] - 4) & (y < z.shape[0] - 4)
        q = np.stack([x[ok], y[ok]], 1) * c["w"] / z.shape[1]
        cam = np.array(c["cam"])
        R = Ro.from_rotvec(cam[:3]).as_matrix()
        cen = np.array([0, -0.195, 0.338])
        u, _ = proj(cen[None], cam, c["f"], c["w"], c["h"])
        q = q[np.hypot(*(q - u[0]).T) < 4.5 * c["sz"]]
        if len(q) < 20:
            continue
        q = q[np.random.default_rng(0).permutation(len(q))[:900]]
        d = np.c_[(q[:, 0] - c["w"] / 2) / c["f"], (q[:, 1] - c["h"] / 2) / c["f"], np.ones(len(q))]
        z0 = (R @ cen + cam[3:])[2]
        # 머리 가운데를 지나는, 카메라를 마주 보는 평면에서 본다
        p = (d * z0 - cam[3:]) @ R
        t = np.linspace(-0.05, 0.05, 21)
        ray = (d @ R) / np.linalg.norm(d, axis=1)[:, None]
        P = (p[:, None] + ray[:, None] * t[None, :, None]).astype(np.float32)
        f = fold(P)
        s, m = B.bones(f)
        h = np.minimum(s, m)
        i = h.argmin(1)
        a = np.arange(len(q))
        h = h[a, i]
        Q = P[a, i]
        ear = (B.ear_field(f)).min(1)
        v = Q - cen
        ang = np.degrees(np.arctan2(np.abs(v[:, 0]), v[:, 2]))
        yaw = float(np.degrees(np.arctan2(R[2] @ np.array([1, 0, 0]), R[2] @ np.array([0, 1, 0]))))
        out.append((k, yaw, h, ang, ear, Q))
    # 정면에 가까운 사진부터. 비슷하게 정면이면(8도 안) 얼굴이 더 잘 맞은 사진이 먼저다. 잰 각도가 조금 달라졌다고 볼 털 두께가 바뀌지 않게
    front = min((abs(o[1]) for o in out), default=0) + 8
    return sorted(out, key=lambda o: (0, C[o[0]]["sil"]) if abs(o[1]) < front else (1, abs(o[1])))


def legs(job, C, big):
    """앞다리의 굵기(m, 모형 크기): 팔꿈치와 발목 사이에서 다리에 직각으로 잰 폭. 못 재면 None
    big: 3D의 머리가 몸에 견줘 큰 정도(비율). 사진과 3D의 크기를 얼굴로 맞췄으므로 다리는 그만큼 크게 잡는다"""
    out = []
    for k, c in C.items():
        dog = job.found[k]
        z = dog.mask
        px = z.shape[1] / c["w"]
        depth = proj(np.array([[0, -0.195, 0.338]]), np.array(c["cam"]), c["f"], c["w"], c["h"])[1]
        m = float(depth[0]) / c["f"] / px * big  # 한 픽셀의 길이
        for elbow, wrist in LEGS:
            if min(dog.scores[elbow], dog.scores[wrist]) < 0.5:
                continue
            a, b = dog.points[elbow][:2], dog.points[wrist][:2]
            long = np.hypot(*(b - a))
            u = (b - a) / max(long, 1e-6)
            if long * m < 0.045 or u[1] < 0.8:  # 접었거나 옆으로 뻗은 다리
                continue
            r = np.arange(-0.12 / m, 0.12 / m, 0.5)
            v = []
            for t in (0.55, 0.70, 0.85):
                q = a + u * long * t + r[:, None] * np.array([-u[1], u[0]])
                on = nd.map_coordinates(z.astype(np.float32), q.T[::-1], order=0) > 0
                off = np.flatnonzero(~on)
                i = np.searchsorted(off, len(r) // 2)
                if on[len(r) // 2] and 0 < i < len(off):
                    v.append((off[i] - off[i - 1] - 1) * 0.5 * m)
            if v:
                out.append(np.median(v))
    # 겹쳐 보이거나 배의 털과 이어진 다리는 굵게 재진다. 가는 쪽이 맞다
    return float(np.percentile(out, 25)) if out else None


MANED = ("pomeranian", "fluffy pomeranian", "japanese spitz", "american eskimo dog", "samoyed")
SEC = ((0, 25), (25, 50), (50, 75), (75, 100), (100, 120), (120, 140))


def table(o, ymax=50, off=0.012, far=0.055):
    """정면에 가까운 사진들에서 방향별 두께(왼쪽, 오른쪽 중 작은 쪽: 몸이 뒤에 비친 쪽을 피한다)"""
    r = []
    for k, yaw, h, ang, ear, Q in o:
        if abs(yaw) > ymax:
            continue
        t, two = [], []
        for a, b in SEC:
            v = [
                np.median(h[s])
                for s in ((ang >= a) & (ang < b) & (ear > off) & (Q[:, 0] * g > 0) for g in (1, -1))
                if s.sum() > 5
            ]
            v = [x for x in v if x < far]
            t.append(min(v) if v else np.nan)
            two.append(len(v) == 2)  # far보다 먼 것은 얼굴 둘레 털이 아니라 몸이다
        for j in (3, 2, 1, 0):  # 한쪽만 보이는데 그 아래보다 훨씬 두꺼우면 뒤의 몸이나 꼬리다
            low = next((v for v in t[j + 1 :] if np.isfinite(v)), np.nan)
            next_to = np.isfinite(t[j + 1]) or (j > 0 and np.isfinite(t[j - 1]))
            many = 1.6 if low == t[j + 1] else 2.0
            if (not two[j] and t[j] > many * max(low, 0.004)) or (
                not next_to
                and t[j] > 3 * max(low, 0.004)  # 위아래와 이어지지 않고 홀로 두꺼운 곳은 귀다
            ):
                t[j] = np.nan
        r.append(t)
    return np.array(r) if r else np.full((1, len(SEC)), np.nan)


def hanging(read):
    """둥글게 깎은 머리에서 귀는 따로 늘어진 정도(0~1). 공 모양이 뚜렷하지 않은데 털이 곱슬이면 귀까지 한 공으로 빗은 것이 아니다"""
    ball = read.get("ball")
    if ball is None:
        return 0.0
    return float(step(1.10, 0.80, np.float32(ball - 0.25 * np.clip(read["curly"], 0, 2))))


def ears_apart(t, hang):
    """귀가 머리와 한 공이 아니라 따로 늘어진 정도(0~1)와, 그때의 머리 반지름, 귀가 나온 정도(m), 귀가 턱 아래까지 내려온 정도.
    t: 방향별 두께(table), hang: 사진에서 귀가 늘어져 보이는 정도(hanging). 귀 높이가 머리보다 훨씬 넓으면 따로 늘어진 귀다(푸들).
    귀가 늘어져 보이는 강아지는 귀가 붙은 자리(50~75도)부터 귀로 보고, 조금만 넓어도 믿는다"""
    best = (0.0, BIG, 0.030, 0.0)
    for top, low, widest, thin, clear, sure in (
        (3, 3, np.nanmedian, 0.010, 0.020, 1.0),
        (2, 2, np.nanmax, 0.003, 0.008, hang),
    ):
        ear = t[low:5]
        if sure <= best[0] or np.isnan(t[:top]).all() or np.isnan(ear).all():
            continue
        crown, out = np.nanmedian(t[:top]), widest(ear)
        apart = sure * float(step(thin, clear, np.float32(out - crown)))
        if apart > best[0]:
            wide = float(np.clip(1.06 * crown + 0.010, 0.016, BIG))
            far = float(np.clip(0.25 * np.nanmin(ear) + 0.75 * np.nanmax(ear), 0.030, 0.080))
            long = 0.0 if np.isnan(t[5]) else float(step(0.7, 1.0, np.float32(t[5] / out)))
            best = (apart, wide, round(far, 4), long)
    return best


def hang(V, end):
    """처진 귀의 끝을 사진에서 잰 높이(head_shape.ear_end)에 맞춘다. 털이 긴 귀는 털을, 짧은 귀는 살을 늘이거나 줄인다.
    품종의 보통 길이로 두면 귀털을 기른 강아지도 깎은 강아지도 모두 같은 귀가 된다"""
    low, sure = end
    F, L = V["face"], V["coat"]["L"]
    long, hair = F.get("el", V["ear"]["len"]), float(np.mean(L[7]))
    # 귀 살의 끝에서 털 길이의 0.6배만큼 더 내려와 보인다
    made = F.get("eh", V["ear"]["z"]) - long + 0.008 - 0.6 * hair
    more = made - low  # 사진의 귀가 이만큼 더 길다
    more = np.sign(more) * max(abs(more) - 0.006, 0) * (0.5 + 0.4 * sure)
    if hair > 0.015:
        grown = float(np.clip(hair + more / 0.6, 0.35 * hair, max(min(2.4 * hair, 0.095), hair)))
        L[7] = (np.array(L[7], float) * grown / hair).tolist()
        more -= 0.6 * (grown - hair)
    F["el"] = float(np.clip(long + more, 0.75 * long, 1.35 * long))


EAR_AT = -0.175  # ey가 0일 때 처진 귀 가운데의 자리(모형의 y, m)
EARS_AHEAD = (
    -0.007
)  # 옆모습 사진이 없을 때 귀를 앞으로 옮기는 거리(m). 사진으로 잰 귀는 대개 이만큼 더 앞에 있다


def set_ears(V, place):
    """처진 귀를 옆모습 사진에서 잰 앞뒤 자리(head_shape.ear_place)로 옮긴다. 윤곽에는 귀의 앞뒤가 안 보여, 그대로 두면 뒤통수에 붙는다"""
    F = V["face"]
    move = EARS_AHEAD
    if place:
        at, half, sure = place
        sure *= (
            abs(half - F.get("ew", V["ear"]["wid"])) < 0.010
        )  # 귀의 한 조각만 보였으면 안 믿는다
        move += (0.7 * (at - EAR_AT - F.get("ey", 0.0)) - move) * sure
    F["ey"] = F.get("ey", 0.0) + float(np.clip(move, -0.015, 0.005))


def between_ears(V, seen):
    """처진 귀가 볼 옆을 덮은 강아지의 얼굴 너비. 윤곽에는 귀의 바깥쪽만 보여서, 그대로 맞추면 머리뼈가 귀까지 넓어지고 귀는 그 뒤로 밀려
    넓적한 인형 얼굴이 된다. 사진에서 두 귀 사이로 보이는 얼굴(head_shape.look)만큼 볼을 좁히고 귀를 볼 옆으로 당긴다"""
    if seen is None or seen["ear"] is None or seen["apart"] < 0.05:
        return
    F, L, sure = V["face"], V["coat"]["L"], seen["apart"]
    jaw = float(np.mean([seen["head"][i] * np.sin(np.radians(10 * i)) for i in (10, 11)]))
    was = F["cw"]
    F["cw"] += (min(was, float(np.clip(jaw / JAW, 0.84, 1.10))) - was) * sure
    F["mw"] = min(F["mw"] * (was / F["cw"]) ** 0.6, max(F["mw"], 1.20))
    for k in ("sw", "fw"):
        F[k] += (min(F[k], 1.08) - F[k]) * sure
    if V["coat"]["type"] in ("wavy", "long", "curly"):
        F["ey"] = F.get("ey", 0.0) + (min(F.get("ey", 0.0), -0.022) - F.get("ey", 0.0)) * sure
        F["eo"] = F.get("eo", V["ear"]["out"])
        F["eo"] += (min(F["eo"], 0.0) - F["eo"]) * sure
        F["ew"] = max(F.get("ew", V["ear"]["wid"]), 0.029 * sure)
        # 귀 살이 짧고 털만 길면 귀가 볼에서 벌어진 지푸라기처럼 보인다
        hair = float(np.mean(L[7]))
        less = max(hair - FRINGE, 0) * sure
        if less:
            L[7] = (np.array(L[7], float) * (hair - less) / hair).tolist()
            long = V["ear"]["len"]
            F["el"] = float(
                min(F.get("el", long) + 0.25 * less, max(1.45 * long, F.get("el", long)))
            )


# 주둥이의 폭과 두께의 끝값
RETRIEVER = {"golden retriever": (0.95, 1.05), "labrador retriever": (1.06, 1.10)}


def brow_over_muzzle(V, slim):
    """리트리버의 이마는 눈 위로 둥글게 솟고, 눈 사이에서 한 번 꺾여 좁은 주둥이로 이어진다. 정면 사진의 윤곽에는 이 굴곡이 안 보여서,
    맞추는 대로 두면 이마가 납작하고 주둥이가 얼굴만큼 넓어진다. slim: RETRIEVER의 값"""
    F = V["face"]
    F["mw"], F["md"] = min(F["mw"], slim[0]), min(F["md"], slim[1])
    F["fz"] = max(F["fz"], F["ez"] + 0.0335 - 0.3735)  # 눈썹 위의 이마
    F["sh"] = max(F["sh"], (F["ez"] + 0.0385 - 0.3380) / 0.0430)  # 정수리
    # 이마가 눈 위에서 벽처럼 서지 않고 뒤로 누우며, 정수리는 혹이 아니라 넓고 완만하다
    F["fy"], F["st"] = -0.0040, min(F["st"], -0.0035)
    F["fw"], F["sw"] = max(F["fw"], 1.10), max(F["sw"], 1.0)


def jaw_under_fluff(V):
    """목털이 있는 강아지의 볼은 눈높이에서 턱으로 갈수록 좁아지고, 사진의 윤곽에 보이는 것은 그 뒤의 목털이다. 윤곽에 볼을 맞추면 턱이
    둥근 주머니처럼 넓어진다. 얼굴이 납작한 강아지는 볼이 정말 넓다"""
    F, c = V["face"], V["coat"]
    neck = float(np.mean(c["L"][1]))
    much = float(step(0.012, 0.019, np.float32(neck)) * step(-0.266, -0.274, np.float32(F["ny"])))
    for k, most in (("cw", 0.84), ("sw", 1.02), ("fw", 1.02)):
        F[k] += (min(F[k], most) - F[k]) * much


PLUSH = 1.45  # 비숑의 몸털을 품종의 보통 길이보다 이만큼 더 세운다
JAW = 0.058  # cw가 1일 때 두 귀 사이로 보이는 턱의 반너비(m)
CHUBBY = {"chow chow"}  # 얼굴 살이 두툼하게 접히는 견종
FRINGE = 0.024  # 볼 옆에 붙은 귀의 털 길이(m)


def chubby(job, V):
    """차우차우: 이마와 볼의 살이 두툼하게 접혀 작은 눈이 그 사이에 묻힌다. 얼굴의 살(Any.bones)과 주름(Any.crease)이 쓰는 정도 fat을 정한다"""
    breeds = [(b, v) for b, v in job.read["breeds"] if not b.startswith("mixed")][:5]
    w = np.exp(0.55 * (np.array([v for _, v in breeds]) - breeds[0][1]))
    fat = float(w @ np.array([b in CHUBBY for b, _ in breeds]) / w.sum())
    fat = float(step(0.15, 0.40, np.float32(fat)))
    if fat < 0.05:
        return
    F, L = V["face"], V["coat"]["L"]
    F["fat"] = fat
    F["er"] *= 1 - 0.14 * fat
    F["eo_"] = F["eo_"] + (min(F["eo_"], 0.62) - F["eo_"]) * fat
    # 귀는 작고 두툼하고 끝이 둥글며 서로 멀다
    F["el"] = F.get("el", V["ear"]["len"]) * (1 - 0.06 * fat)
    F["eb"] = F.get("eb", V["ear"]["x"]) + 0.0030 * fat
    F["eh"] = F.get("eh", V["ear"]["z"]) - 0.0030 * fat
    V["ear"]["blunt"] = min(V["ear"].get("blunt", 0.56), 0.56 - 0.16 * fat)
    F["mw"] = max(F["mw"], 1.50 + 0.45 * fat)
    F["md"] = max(F["md"], 1.30 + 0.95 * fat)
    F["ns"] = max(F["ns"], 0.80 + 0.25 * fat)
    F["pad"] = max(
        F.get("pad", 0.0), 0.0090 * fat
    )  # 두툼한 윗입술이 입을 덮어 주둥이가 곰처럼 네모나다
    F["mh"] = max(F.get("mh", 1.0), 1 + 0.25 * fat)
    # 털을 짧게 깎았어도 목은 살이 접혀 머리만큼 굵다
    for k in ("neck", "throat"):
        if k in V["body"]:
            V["body"][k] = [v * (1 + 0.10 * fat) for v in V["body"][k]]
    for i, least in ((0, 0.032), (1, 0.048), (4, 0.012)):
        now = float(np.mean(L[i]))
        L[i] = (np.array(L[i], float) * (1 + fat * (max(least / now, 1) - 1))).tolist()


NECK, THROAT = (0.0420, 0.0350), (0.0360, 0.0290)  # 보통 강아지의 목(shape.py)
BULL_NECK = {"shiba inu", "akita"}  # 목살과 목털이 두꺼워 머리와 어깨가 한 기둥처럼 이어지는 견종


def thick_neck(V):
    """시바견과 아키타: 목이 머리만큼 굵다. 품종의 보통 목으로 두면 얼굴은 닮아도 목이 홀쭉한 여우로 보인다"""
    Y, L = V["body"], V["coat"]["L"]
    for k, usual in (("neck", NECK), ("throat", THROAT)):
        Y[k] = [round(max(v, u * w), 4) for v, u, w in zip(Y.get(k, usual), usual, (1.22, 1.45))]
    L[1] = (np.array(L[1], float) * 1.5).tolist()


CHEEKS = [0.018, 0.029, 0.036, 0.040, 0.036]  # 정수리, 귀 옆, 볼, 턱 옆, 턱 밑의 털 두께(m)


def hide_ears(V):
    """시추, 말티즈처럼 머리털을 길러 둥글게 자른 강아지: 볼의 털이 옆으로 둥글게 부풀고, 귀는 그 털에 이어져 머리에 붙어 내려온다.
    귀털만 밖으로 뻗게 두면 머리는 좁고 귀만 따로 벌어진 사냥개로 보인다"""
    F, R = V["face"], V["ruff"]
    V["fall"] = 0.026
    if V["flare"]:
        # 사진의 귀가 바깥으로 나온 만큼은 귀털이 아니라 귀의 자리와 볼이 넓은 것으로 본다
        more = float(np.mean(np.maximum(np.array(V["flare"][:3]) - 0.008, 0)))
        F["eb"] = F.get("eb", V["ear"]["x"]) + 0.9 * more
        F["cw"] *= 1 + 12 * more
        V["flare"] = [round(min(v, 0.008), 4) for v in V["flare"]]
    if R:
        R["prof"] = [max(a, b) for a, b in zip(R["prof"], CHEEKS)]
        R["side"] = max(R["side"], CHEEKS[2])


def chow_ruff(V):
    """차우차우의 갈기: 볼과 목덜미의 털이 얼굴을 사자처럼 두른다"""
    fat, R = V["face"].get("fat", 0.0), V["ruff"]
    if R and fat:
        least = [fat * v for v in (0.008, 0.015, 0.019, 0.026, 0.026)]
        # 작은 귀가 머리털에 묻히지 않게 정수리는 낮게 두고, 갈기의 겉은 솜처럼 고르게 한다
        R["prof"][0] += (min(R["prof"][0], 0.010) - R["prof"][0]) * fat
        R["top"] = R["prof"][0]
        R["plush"] = max(R["plush"], 0.8 * fat)
        R["prof"] = [round(max(a, b), 4) for a, b in zip(R["prof"], least)]
        R["side"], R["top"] = max(R["side"], least[2]), max(R["top"], least[0])
        R["puff"] = max(R["puff"], 0.011 * fat)


def refine(job, V, C):
    F = V["face"]
    c = V["coat"]
    m = lambda i: float(np.mean(c["L"][i]))
    # 1. 눈 크기: 두 눈 사이 거리에 견준 눈 너비와, 눈을 뜬 모양(높이 / 너비)
    wide, tall = eyes.size(job, F["er"] / F["ex"] / 1.15)
    V["eye"], V["open"] = round(wide, 3), round(tall, 2)
    half = wide * GAP * F["ex"]  # 뜬 눈 너비의 절반(m) = 눈알이 보이는 폭 + 검은 눈꺼풀 0.9mm
    F["er"] = float(np.clip((half - 0.0009) / 0.955, 0.0036, 0.0098) / 0.80)
    F["eo_"] = float(np.clip((tall * half - 0.0009) / (half - 0.0009) * 1.02, 0.50, 0.98))
    if c.get("round"):  # 털에 묻힌 눈은 사진에서 납작하게 재지지만, 뜬 눈은 동그랗다
        F["eo_"] = max(F["eo_"], 0.85)
    chubby(job, V)
    if job.read["breeds"][0][0] in BULL_NECK:
        thick_neck(V)
    if (
        job.read["breeds"][0][0] in MANED
    ):  # 스피츠의 까만 눈은 둥글고 수평이다. 눈꼬리가 올라가면 화난 여우로 보인다
        F["level"] = 1.0
        F["eo_"] = max(F["eo_"], 0.84)
    # 코 크기: 두 눈 사이 거리에 견준 코 너비
    k = nose.size(job, C, F["ns"] * 0.0138 * 1.07 / F["ex"], flat=F["ny"] > FLAT_FACE)
    was = F["ns"]
    F["ns"] = float(np.clip(k * F["ex"] / (0.0138 * 1.07), 0.50, 1.25))
    F["no"] = 0.0100 * max(
        was - F["ns"], 0.0
    )  # 작아진 코가 얼굴 속으로 묻히지 않게, 코끝은 제자리에 둔다
    V["nose"] = round(k, 3)
    # 2. 가위로 다듬는 강아지의 다리 털 두께
    c["legs"] = None
    if (c.get("round") or c["type"] == "curly") and V["ear"]["type"] == "drop":
        wide = np.clip(legs(job, C, V["body"]["head"]) or USUAL_LEG, 0.036, 0.100)
        c["legs"] = round(float((wide**0.8 * USUAL_LEG**0.2 - LEG_SKIN) / 2), 4)
    # 3. 처진 귀의 길이와 앞뒤 자리
    if V["ear"]["type"] == "drop" and (end := head_shape.ear_end(job, C)):
        hang(V, end)
    if V["ear"]["type"] == "drop" and c["type"] in ("smooth", "wire"):
        set_ears(V, head_shape.ear_place(job, C))
    if V["ear"]["type"] == "drop" and c.get("round") != 2:
        between_ears(V, head_shape.look(job, C))
    if slim := RETRIEVER.get(job.read["breeds"][0][0]):
        brow_over_muzzle(V, slim)
    if V["ear"]["type"] != "drop" and c["type"] == "smooth":
        jaw_under_fluff(V)
    # 4. 얼굴 둘레 털
    V["ruff"] = None
    c["ball"] = None
    # 비숑은 곱슬이어도 빗어 부풀린다. 아주 또렷하게 말렸을 때만 곱슬로 남긴다
    c["tight"] = job.read["curly"] > (1.5 if job.read["breeds"][0][0] == "bichon frise" else 0)
    if (
        c.get("round") == 2 and not c["tight"]
    ):  # 말리지 않고 부푼 털(비숑)은 몸에서도 솜처럼 일어선다
        for i in (0, 1):
            c["L"][i] = (np.array(c["L"][i], float) * min(PLUSH, max(0.051 / m(i), 1))).tolist()
    if c.get("round") == 2 and c["tight"]:  # 말린 털은 편 길이보다 훨씬 얇게 보인다
        for i in (0, 1, 3):
            c["L"][i] = (np.array(c["L"][i], float) * 1.35).tolist()
    if c["type"] != "smooth" and C:
        o = outline(job, V, C)
        t = table(
            o,
            off=0.012 + (0.5 * m(7) if V["ear"]["type"] == "drop" and c.get("round") != 2 else 0),
            far=0.090 if c.get("round") == 2 else 0.055,
        )  # 처진 귀는 귀털이 부푼 만큼 더 떨어진 곳만 머리털로 본다
        n = int(np.isfinite(t).any(1).sum())
        # 볼의 두께는 사진 한 장에서 잰다. 여러 장의 가장 작은 값은 귀나 몸에 가린 사진의 값이다
        side = next((float(np.nanmin(v)) for v in t[:, 2:4] if np.isfinite(v).any()), np.nan)
        t = np.array(
            [next((float(v) for v in t[:, j] if np.isfinite(v)), np.nan) for j in range(t.shape[1])]
        )
        g = lambda *i: next((float(t[j]) for j in i if np.isfinite(t[j])), np.nan)
        side = (
            side
            if np.isfinite(side)
            else np.nan
            if V["ear"]["type"] == "drop" and c["type"] != "dense"
            else g(4)
        )
        top = g(0, 1)
        if c.get("round") == 2:
            h, u = np.nanmedian(t[2:5]), np.nanmedian(t[:2])
            c["ball"] = (
                [
                    float(np.clip(x, 0.016, BIG))
                    for x in (h * 1.06 + 0.017, (u if np.isfinite(u) else h) + 0.004)
                ]
                if np.isfinite(h)
                else None
            )
            c["shape"] = c["ears"] = None
            if shape_ := head_shape.look(job, C):
                c["shape"] = head_shape.cut(
                    shape_, job.read.get("ball"), F["sw"], head_shape.chin(job, C)
                )
                c["ball"] = c["shape"]["ball"]
                F["ey"] = c["shape"].get("back", F.get("ey", 0.0))
            elif c["ball"]:
                apart, wide, *ears = ears_apart(t, hanging(job.read))
                if apart > 0:
                    c["ball"][0] += (min(wide, c["ball"][0]) - c["ball"][0]) * apart
                    c["ears"] = [round(apart, 3), *ears]
        else:
            nk = m(1)
            # 정면 사진이 없어서 못 재면 목털 길이로 짐작한다. 포메라니안처럼 목털이 길수록 더 부푼다
            pri = (0.30 + 0.14 * step(0.045, 0.065, np.float32(nk))) * nk
            pri = float(pri) if c["type"] == "dense" and nk > 0.03 else 0.0
            side = float(np.clip(side if np.isfinite(side) else pri, 0, 0.80 * nk))
            top = float(np.clip(top if np.isfinite(top) else 0.5 * side, 0, 0.90 * nk))
            if V["ear"]["type"] == "drop" and c["type"] == "wavy" and not c.get("round"):
                # 귀털이 긴 스패니얼은 벌어진 귀털이 볼 털로 재진다. 볼 털로 세우면 귀가 갈기에 묻혀 사자처럼 보인다
                fringe = float(
                    step(0.032, 0.040, np.float32(m(7))) * step(0.045, 0.038, np.float32(nk))
                )
                side *= 1 - fringe
                top += (min(top, 0.006) - top) * fringe
                t[2:6] = np.where(fringe > 0.5, np.nan, t[2:6])
            if V["ear"]["type"] == "drop" and c["type"] != "dense":
                # 늘어진 귀털도 옆으로 부푼 볼 털처럼 재진다. 그만큼 볼 털을 세우면 귀가 묻히고 얼굴이 사자처럼 된다(시추, 아프간하운드)
                side, top = min(side, 0.018), min(top, 0.012)
                t[2:6] = np.where(t[2:6] > 0.022, np.nan, t[2:6])
            if V["ear"]["type"] == "prick" and c["type"] == "dense" and not c.get("round"):
                # 털이 짧은 강아지(시바견)의 귀 사이 털은 5mm쯤이다. 훨씬 두꺼우면 엎드린 몸이 머리 뒤로 비친 것이라 볼도 못 믿는다
                behind = float(
                    step(0.044, 0.038, np.float32(nk)) * step(0.011, 0.015, np.float32(top))
                )
                top += (0.005 - top) * behind
                side += (min(side, 0.35 * nk) - side) * behind
                t[2:6] = np.where(behind > 0.5, np.nan, t[2:6])
            if job.read["breeds"][0][0] in MANED:
                # 갈기가 몸까지 이어지면 윤곽에 갈기가 따로 안 보여 얼굴 살만 얇게 재진다. 그대로 두면 목이 가는 여우처럼 된다
                least = 1.1 * pri * float(step(0.040, 0.050, np.float32(nk)))
                t[2:6] = np.where(t[2:6] < least, np.nan, t[2:6])
                side = max(side, least)
            if V["ear"]["type"] == "semi":
                # 옆으로 접힌 귀도 옆으로 부푼 털처럼 재진다. 갈기가 긴 콜리와 셸티 말고는 볼 털이 목털의 절반을 넘지 않는다
                side = min(side, (0.45 + 0.35 * float(step(0.064, 0.074, np.float32(nk)))) * nk)
                top = min(top, 0.30 * side)
            top = min(top, 1.3 * side + 0.006)
            # 짧고 빽빽한 볼 털(시바견, 허스키)은 겉면이 매끈하고, 긴 털(포메라니안)은 끝이 흩어진다
            plush = float(step(0.068, 0.044, np.float32(nk))) * (c["type"] == "dense")
            cap = lambda v, lo, hi: float(np.clip(v, lo, hi))
            mid = (
                cap(t[2], min(top, side), 1.15 * max(top, side))
                if np.isfinite(t[2])
                else top + (0.35 + 0.25 * plush) * (side - top)
            )
            if V["ear"]["type"] == "semi" and nk < 0.070:
                mid = min(mid, top + 0.7 * (side - top))
            # 짧은 볼 털은 볼에서 가장 두껍고 턱 쪽으로 얇아진다. 긴 갈기는 아래로 갈수록 두껍다
            least = (1 - 0.45 * plush) * side
            low = cap(g(4), least, 1.35 * side + 0.004) if np.isfinite(t[4]) else 1.1 * side
            jaw = cap(g(5), low, 1.6 * side + 0.006) if np.isfinite(t[5]) else 1.1 * low
            V["ruff"] = dict(
                side=round(side, 4),
                top=round(top, 4),
                prof=[round(min(v, 0.90 * nk), 4) for v in (top, mid, side, low, jaw)],
                hang=round(float(step(0.022, 0.040, np.float32(side))), 2),
                seen=n,
                plush=round(plush, 2),
                puff=round(
                    (0.35 if V["ear"]["type"] == "drop" and side < 0.026 else 0.56 + 0.22 * plush)
                    * min(side, 0.030)
                    * (c["type"] == "dense"),
                    4,
                ),
            )
            chow_ruff(V)
            # 선 귀 옆으로 길게 늘어진 머리털(요크셔테리어처럼): 양쪽이 비슷하게 부푼 만큼
        V["fall"] = None
        if (
            V["ear"]["type"] == "drop"
            and c["type"] in ("long", "wavy", "wire")
            and not c.get("round")
            and np.mean(c["L"][4]) > 0.045
        ):  # 올드 잉글리시 쉽독처럼 얼굴 털이 아주 긴 강아지: 늘어진 귀에 가려 윤곽으로는 못 재서 머리털 길이로 정한다
            V["fall"] = round(float(np.clip(0.5 * np.mean(c["L"][4]), 0, 0.040)), 4)
        if V["ear"]["type"] != "drop" and c["type"] in ("long", "wavy") and c.get("round") != 2:
            w = []
            for k, yaw, h, ang, ear, Q in o:
                if abs(yaw) > 25:
                    continue
                v = [
                    [
                        np.median(h[s])
                        for s in (
                            (ang >= a) & (ang < b) & (ear > 0.012) & (Q[:, 0] * g > 0)
                            for g in (1, -1)
                        )
                        if s.sum() > 5
                    ]
                    for a, b in SEC[3:5]
                ]
                w += [min(x) for x in v if len(x) == 2 and max(x) < 1.8 * min(x)]
            if w and np.median(w) > 0.014:
                V["fall"] = round(float(np.clip(np.median(w), 0, 0.040)), 4)
                c["L"][7] = (
                    [max(float(np.mean(c["L"][7])), 0.022)] * len(c["L"][7])
                    if isinstance(c["L"][7], (list, tuple))
                    else max(c["L"][7], 0.022)
                )
        # 처진 귀의 털이 귀 살에서 밖으로 부푼 두께: 귀뿌리부터 귀 끝 아래까지 네 칸
        V["flare"] = None
        if V["ear"]["type"] == "drop" and m(7) > 0.015:
            r = []
            L_ = F.get("el", V["ear"]["len"])
            for k, yaw, h, ang, ear, Q in o:
                if abs(yaw) > 30:
                    continue
                v = []
                for a, b in ((0, 0.33), (0.33, 0.66), (0.66, 1.0), (1.0, 1.35)):
                    s = [
                        float(np.median(ear[x]))
                        for x in (
                            (Q[:, 2] < F["eh"] - L_ * a)
                            & (Q[:, 2] >= F["eh"] - L_ * b)
                            & (Q[:, 0] * g > 0)
                            & (ang > 45)
                            & (ear < h + 0.01)
                            for g in (1, -1)
                        )
                        if x.sum() > 4
                    ]
                    v.append(
                        np.nan
                        if not s
                        else min(s)
                        if max(s) > 0.030 and max(s) > 2.2 * min(s)
                        else np.mean(s)
                    )
                r.append(v)
            if r:
                t = np.array(r)[int(np.argmin([np.isnan(v).sum() for v in r]))]
                V["flare"] = ear_fluff(t, bool(c.get("ball")))
        if V["ear"]["type"] == "drop" and c.get("round") == 1:
            hide_ears(V)
    # 5. 짧은 털은 큰 개일수록 몸에 견주어 짧다
    else:
        s = float(np.clip((38 / V["cm"]["backCm"]) ** 0.6, 0.6, 1.12))
        c["L"] = [(np.array(l, float) * s).tolist() for l in c["L"]]
