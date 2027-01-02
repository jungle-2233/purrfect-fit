"""사진마다 강아지 자리, 눈과 코의 자리, 품종 점수, 털과 귀의 종류를 읽는다."""

import gc
from concurrent.futures import ThreadPoolExecutor, wait
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import torch
from dog_look import kind, models, photo_ratio, reader
from dog_look.gpu import DEVICE, run
from PIL import Image
from scipy import ndimage as nd

from . import beside, eyes, hair, known_dogs, nose, warm
from .cutout import SIDE, TURNED_SIDE, Cutout, cut_out
from .dino import MEAN, STD, dino_model, features
from .later import Later, urgent
from .memory import give_back
from .stopping import check
from .table import T

DATA = Path(__file__).parent / "data"


@dataclass
class Job:
    """강아지 한 마리를 만드는 동안 메모리에만 두는 것"""

    images: dict  # 방향 → 사진(RGB)
    found: dict  # 방향 → dog_look.models.Dog
    read: dict  # 사진에서 읽은 값
    cut: dict  # 방향 → cutout.Cutout을 주는 함수(Later)
    weight_kg: float | None = None
    begun: dict = field(default_factory=dict)  # 만들다 멈췄을 때, 끝낸 단계의 답
    begun_kg: float | None = None  # begun을 만들 때의 몸무게
    ahead: dict[str, Later] | None = (
        None  # 색을 칠할 때 쓸 것 가운데 사진만 있으면 되는 것(paint.look_ahead). 몸무게가 바뀌어도 같다
    )
    made: dict = field(default_factory=dict)  # 몸무게(없으면 None) → 다 만든 dog.bin


G = {n: (f"a {n} dog" if "dog" not in n else f"a {n}",) for n in T}
ASK = dict(
    ear=dict(
        drop=kind.EARS["drop"],
        prick=kind.EARS["prick"],
        tip=["a dog whose ear tips fold forward", "a rough collie with tipped ears"],
        button=["a jack russell terrier with button ears", "a dog with small folded ears"],
        rose=["a dog with small rose ears folded back", "a greyhound with ears folded back"],
    ),
    coat=dict(
        smooth=["a dog with a short smooth coat"],
        dense=["a dog with a thick fluffy double coat"],
        long=["a dog with long silky straight hair hanging to the floor"],
        wavy=["a dog with feathered wavy fur"],
        curly=["a dog with tightly curled fur"],
        wire=["a dog with a rough wiry coat"],
    ),
    tail=dict(
        curl=["a dog with a tail curled over its back"],
        hang=["a dog with a long tail hanging down"],
        up=["a dog holding its tail up"],
        dock=["a dog with a very short docked tail"],
    ),
)
BK = {k: np.load(DATA / f"{k}bank.npz")["f"].astype(np.float32) for k in ("nose", "eye")}


def _spots(f, b, sz):
    """그림(왼쪽 위 b, 폭 2sz)의 칸마다의 특징 f에서 눈일 만한 자리 둘과 코일 만한 자리 하나. 값은 (x, y, 닮은 정도)"""
    h = len(f)
    Y, X = np.mgrid[:h, :h]
    R = {}
    for k, n, q in (("nose", 6, 1), ("eye", 10, 2)):
        s = np.sort(f @ BK[k].T, -1)[..., -n:].mean(-1)
        z = s.copy()
        R[k] = []
        for _ in range(q):
            i, j = np.unravel_index(z.argmax(), z.shape)
            a = np.exp((s - s[i, j]) / 0.03) * (np.hypot(X - j, Y - i) < 2.3)
            a /= a.sum()
            R[k].append(
                (
                    b[0] + ((a * X).sum() + 0.5) / h * 2 * sz,
                    b[1] + ((a * Y).sum() + 0.5) / h * 2 * sz,
                    float(s[i, j]),
                )
            )
            z[np.hypot(X - j, Y - i) < 4] = -1
    return R["eye"], R["nose"][0]


def face(im, mask, p):
    """눈과 코: 자리를 표시해 둔 사진들의 특징과 견줘 찾는다(data/nosebank.npz, data/eyebank.npz)"""
    sz = max(np.ptp(p[:5, 0]), np.ptp(p[:5, 1]))
    c0 = p[:5].mean(0)
    for go in (0, 1):
        x, y = c0
        b = [int(v) for v in (x - sz, y - sz, x + sz, y + sz)]
        c = im.crop(b).resize((560, 560), Image.LANCZOS)
        # 오려낸 자리가 조금 모자라도 눈과 코가 빠지지 않게 한 칸 넓게 본다
        dog = nd.binary_dilation(np.asarray(mask.crop(b).resize((40, 40), Image.BOX)) > 0)
        e, no = _spots(features(c, np.kron(dog, np.ones((14, 14), bool))), c0 - sz, sz)
        if 0.50 < no[2] < 0.56 or any(0.57 < v[2] < 0.63 for v in e):
            # 배경을 덜 보면 닮은 정도가 0.04까지 낮게 나온다. 눈인지 코인지 아슬아슬하면 배경까지 다 보고 정한다
            e, no = _spots(features(c, np.ones((560, 560), bool)), c0 - sz, sz)
        e = [v for v in e if v[2] > 0.62]
        if not e or no[2] < 0.55:
            return e, no if no[2] > 0.55 else None, sz
        m = np.mean([v[:2] for v in e], 0)
        d = np.hypot(*(np.array(no[:2]) - m))
        c0 = (m + np.array(no[:2])) / 2 - np.array([0, 0.25 * d])
        s2 = max(2.0 * d, 1.5 * (np.hypot(*(np.array(e[0][:2]) - e[1][:2])) if len(e) > 1 else 0))
        if go == 0 and 0.6 < s2 / sz < 1.7 and np.hypot(*(c0 - p[:5].mean(0))) < 0.35 * sz:
            break
        sz = s2
    return e, no, sz


def width(im, n, d):
    """코 폭: 찾은 자리에서 이어지는 까만 덩어리의 가로"""
    r = 0.40 * d
    x0, y0 = max(int(n[0] - r), 0), max(int(n[1] - r), 0)
    part = np.array(im)[y0 : int(n[1] + r), x0 : int(n[0] + r)]
    c = nd.gaussian_filter(part @ np.array([0.3, 0.59, 0.11]), max(0.02 * d, 0.5))
    Y, X = np.mgrid[: c.shape[0], : c.shape[1]]
    q = np.hypot(X + x0 - n[0], Y + y0 - n[1])
    # 얼굴이 납작하거나 작게 찍히면 눈과 코가 몇 픽셀 사이라 한 칸도 안 들어간다
    near, away = q < max(0.10 * d, 1.0), q > 0.28 * d
    if not near.any() or not away.any():
        return None
    lo, hi = np.percentile(c[near], 20), np.percentile(c[away], 60)
    if hi - lo < 18:
        return None
    lb, k = nd.label(c < lo + 0.42 * (hi - lo))
    u = lb[near]
    u = u[u > 0]
    if not len(u):
        return None
    y, x = np.nonzero(lb == np.bincount(u).argmax())
    w, h = np.ptp(x) + 1, np.ptp(y) + 1
    ok = x.min() > 1 and y.min() > 1 and x.max() < c.shape[1] - 2 and w < 0.62 * d and w > 0.12 * d
    return (
        dict(
            x=float((x.min() + x.max()) / 2 + x0),
            y=float((y.min() + y.max()) / 2 + y0),
            w=float(w),
            h=float(h),
        )
        if ok
        else None
    )


WHT = [
    "a white dog",
    "a cream white dog",
    "a dog with white markings on its face",
    "a black and white dog",
    "a brown and white dog",
]
SOL = [
    "a solid gray dog",
    "a solid black dog",
    "a solid brown dog",
    "a solid red dog",
    "a blue gray short haired dog",
    "a tan dog",
]
AW = np.load(DATA / "attr_w.npz")
unit = lambda v: v / v.norm(dim=-1, keepdim=True)
ONE = [
    "a dog with a solid single color coat",
    "a dog that is one color all over",
    "a solid gray dog",
    "a solid black dog",
    "a solid brown dog",
    "a solid white dog",
    "a solid red dog",
]
TWO = [
    "a dog with patches of different colors",
    "a two-tone dog",
    "a bicolor dog with white markings",
    "a tricolor dog",
    "a merle dog with spots",
    "a dog with a dark mask and lighter body",
    "a brindle dog",
    "a spotted dog",
    "a black and tan dog",
    "a dog with a dark back and tan legs",
]
# 흰 털에 회색과 검은 털이 대리석처럼 섞인 강아지. 회색 무늬가 흰 털의 그늘과 색이 같아서 따로 물어본다
MERLE = ["a blue merle dog", "a merle dog with a marbled gray coat"]
NOT_MERLE = ["a white dog", "a black and white dog", "a brown and white dog", "a black dog"]
NOT_MERLE += ["a white dog with colored patches", "a tricolor dog", "a gray dog"]
CURLY = ["a dog with tight curly fur", "a dog with curly woolly fur"]
BRUSHED = ["a dog with fluffy brushed straight fur", "a dog with a smooth powder puff haircut"]
# 머리와 귀를 한 공으로 둥글게 깎았는지, 정수리는 납작하고 귀가 따로 늘어졌는지. 말티즈도 비숑처럼 깎으므로 품종 이름과 따로 묻는다
BALL = [
    "a bichon frise with a big round powder puff head",
    "a dog groomed with a round fluffy ball shaped head",
    "a teddy bear haircut, a dog whose ears blend into a round fluffy head",
    "a dog with an afro",
]
HANGING = [
    "a dog with a flat top of the head and long ears hanging down",
    "a dog with short hair on top of its head and fluffy hanging ears",
    "a maltese dog with a puppy cut and hanging ears",
    "a shih tzu with a short haircut and hanging ears",
    "a dog with long hair parted in the middle of its head",
    "a dog with straight silky hair on its head",
]
# 색 이름마다의 보통 밝기(0~1). 어둡게 찍힌 사진을 얼마나 밝힐지 정할 때 쓴다. 0은 여러 색이 섞인 강아지
SHADE = {
    "a white dog": 0.75,
    "a cream colored dog": 0.58,
    "a light tan dog": 0.42,
    "a golden colored dog": 0.30,
    "a red orange dog": 0.19,
    "a reddish brown dog": 0.14,
    "a chocolate brown dog": 0.065,
    "a dark brown dog": 0.05,
    "a black dog": 0.022,
    "a gray dog": 0.18,
    "a light silver gray dog": 0.36,
    "a fawn colored dog": 0.34,
    "a black and white dog": 0,
    "a black and tan dog": 0,
    "a brown and white dog": 0,
    "a dog with a dark back and light legs": 0,
}


def shade(names):
    """털색 이름마다의 점수(SHADE) → 털색의 보통 밝기, 한 가지 색이라고 믿는 정도(0~1), 흑백·회색이라고 믿는 정도(0~1),
    바탕이 검다고 믿는 정도(0~1). 반들거리는 검은 털은 "검고 흰 강아지"로도 읽혀서, 흰 털이 있는지는 white로 따로 본다"""
    s = np.array([names[t] for t in SHADE])
    w = np.exp((s - s.max()) * 1.6)
    w /= w.sum()
    L = np.array(list(SHADE.values()))
    one = L > 0
    gray = np.array(
        [
            ("white" in t or "black" in t or "gray" in t)
            and "brown" not in t
            and "tan" not in t
            and "cream" not in t
            for t in SHADE
        ]
    )
    black = np.array(["black" in t or "dark back" in t for t in SHADE])
    return (
        float(np.exp((w[one] * np.log(L[one])).sum() / w[one].sum())),
        float(w[one].sum()),
        float(w[gray].sum() / w[:-1].sum()),
        float(w[black].sum()),
    )


def versus(view, a, b):
    """사진이 a의 문장들과 b의 문장들 중 어느 쪽에 가까운지(+면 a)"""
    q = models.match_texts(view, {t: (t,) for t in a + b})
    return max(q[t] for t in a) - max(q[t] for t in b)


@torch.no_grad()
def attr(im, m):
    """부위 값(털 길이·종류, 귀, 꼬리...)을 사진에서 바로 읽기. attr_fit.py가 품종 사진으로 만든 식"""
    y, x = (np.flatnonzero(m.any(way)) for way in (1, 0))
    k = im.width / m.shape[1]
    cx, cy = (x.max() + x.min()) / 2 * k, (y.max() + y.min()) / 2 * k
    r = max(np.ptp(x), np.ptp(y)) * 0.56 * k
    b = [max(cx - r, 0), max(cy - r, 0), min(cx + r, im.width), min(cy + r, im.height)]
    a = np.asarray(im.crop([int(v) for v in b]).resize((224, 224), Image.BICUBIC), np.float32) / 255

    def look(x, y):
        o = dino_model()(pixel_values=x).last_hidden_state
        s = models._load("match")[0].get_image_features(pixel_values=y)
        s = s if torch.is_tensor(s) else s.pooler_output
        return torch.cat([unit(o[:, 0]), unit(o[:, 1:].mean(1)), unit(s)], 1)

    both = ((a - MEAN) / STD, a * 2 - 1)
    v = run(look, *(torch.from_numpy(x).permute(2, 0, 1)[None] for x in both)).numpy()[0]
    return (v - AW["mu"]) @ AW["W"] + AW["b"]


def _ratio(dog):
    try:
        return photo_ratio._measure(dog)
    except IndexError:
        return {}, {}, False  # 강아지가 잘린 옆모습


def ready():
    """AI를 모두 불러오고, 사진과 견줄 문장들을 미리 읽어 둔다. 문장은 이것이 전부라서, 문장 읽는 부분은 치운다"""
    beside.get_ready()
    reader.get_ready()
    models.touch(dino_model())
    known_dogs.ready()
    texts = [
        *G.values(),
        *(tuple(t) for A in ASK.values() for t in A.values()),
        *eyes.KINDS.values(),
        *((t,) for t in WHT + SOL + ONE + TWO + CURLY + BRUSHED + MERLE + NOT_MERLE + list(SHADE)),
        *((t,) for t in BALL + HANGING),
    ]
    models.each(models.see_texts, texts)
    model, processor = models._load("match")
    del model.text_model
    del processor.tokenizer
    warm.warm()
    if DEVICE != "cpu":
        _warm_up()
    give_back()
    gc.freeze()  # 계속 쓸 AI까지 파이썬이 버릴 것을 찾을 때마다 뒤지면, 한 마리에 1초쯤 더 걸린다


def _warm_up():
    """GPU는 AI를 처음 부를 때 준비하느라 느리다. 아무 그림이나 한 번씩 보여 줘 첫 사용자가 기다리지 않게 한다"""
    image = Image.fromarray(np.random.default_rng(0).integers(0, 255, (720, 960, 3), np.uint8))
    box, mask = (200, 100, 700, 600), np.zeros((720, 960), bool)
    mask[100:600, 200:700] = True
    models.find_dog(image)
    models._cut_out(image, box)
    models.find_joints(image, mask, box)
    models.see_image(image)
    attr(image, mask)
    for side in (560, SIDE, TURNED_SIDE):  # 얼굴, 온몸, 돌려 본 온몸을 볼 때의 크기
        features(image.resize((side, side)), np.ones((side, side), bool))


@dataclass
class Seen:
    """사진 한 장에서 읽은 것"""

    dog: models.Dog
    photo: dict  # 눈·코 자리와 부위 값
    body: np.ndarray  # 몸 전체의 특징(SigLIP)
    head: np.ndarray | None  # 머리의 특징. 얼굴이 잘 안 보이면 None
    cut: Later[Cutout]  # 색을 칠할 때에야 쓴다


def _trust(photo, breeds):
    """이 사진이 견종, 털, 귀를 얼마나 잘 알려 주는지(0.05~1). 얼굴이 안 보이면(뒷모습, 위에서 찍음, 고개를 돌림) 견종을 절반쯤만
    맞히고, 어떤 견종 이름과도 안 닮았으면(너무 멀거나, 어둡거나, 잘림) 거의 못 맞힌다. 일부러 나쁘게 찍은 것까지 사진 155장으로 쟀다"""
    eyes, nose = photo["pt"]["eyes"], photo["pt"]["nose"]
    is_face = bool(eyes) and bool(nose) and nose[2] > 0.6
    like = max(breeds.values()) - (10 if is_face else 12)
    return float(np.clip(like / 4, 0.1, 1)) * (1 if is_face else 0.5)


def _is_upright(eyes, nose):
    """눈과 코가 다 보이고 코가 눈 아래에 있는지"""
    if not eyes or not nose:
        return False
    x, y = np.array(nose[:2]) - np.mean([eye[:2] for eye in eyes], 0)
    return y > -0.35 * np.hypot(x, y)


def _is_standing(dog):
    """바로 선 강아지인지: 발이 어깨와 엉덩이보다, 어깨와 엉덩이가 눈과 귀보다 한참 아래에 있다. 잘 안 보인 관절은 뺀다"""
    height = np.ptp(np.nonzero(dog.mask.any(1))[0])

    def middle(*joints):
        found = [dog.points[i, 1] for i in joints if dog.scores[i] > 0.5]
        return np.mean(found) if found else np.nan

    head = middle(*models.EYES, *models.EARS)
    body = middle(*models.SHOULDERS, *models.HIPS)
    return middle(*models.PAWS) - body > 0.3 * height and body - head > 0.1 * height


@models.once
def see_face(image):
    """강아지가 있는 사진의 눈, 코, 얼굴 크기(face). 고른 사진이 좋은지 먼저 볼 때(photo_check) 쓴 답을 이어서 읽을 때 다시 쓴다"""
    dog = models.find_dog(image)
    models.use_idle_cores()
    return face(image, Image.fromarray(dog.mask.astype(np.uint8) * 255), dog.points)


@models.once
def see(image) -> Seen | None:
    """사진 한 장을 읽는다. 강아지가 없으면 None.
    사진을 고를 때마다 서버가 미리 불러 두면, 다 고른 뒤에는 이미 읽은 답을 쓴다"""
    with urgent():
        dog = models.find_dog(image)
        return dog and _see(dog)


@models.at_work()
def _see(g) -> Seen:
    im, p = g.image, g.points
    with ThreadPoolExecutor(1, initializer=torch.set_num_threads, initargs=(1,)) as beside:
        body = beside.submit(models.see_image, kind._crop(g, False))
        parts = beside.submit(attr, im, g.mask)
        models.use_idle_cores()
        e, no, sz = see_face(im)
        d_ = np.hypot(*(np.array(no[:2]) - np.mean([v[:2] for v in e], 0))) if e and no else sz / 2
        r = _ratio(g)
        models.use_idle_cores()
        head = models.see_image(kind._crop(g, True)) if g.scores[:5].min() > 0.25 else None
        photo = dict(
            size=im.size,
            pt=dict(eyes=e, nose=no, nw=width(im, no, d_) if no else None, sz=float(sz)),
            ratio={k: float(v) for k, v in r[0].items()},
            curled=bool(r[2]),
            standing=_is_standing(g),
            attr=parts.result().tolist(),
            eye=eyes.look(im, e),
            nose=None if head is None else nose.guess(head),
        )
        photo["trust"] = _trust(photo, models.match_texts(body.result(), G))
        turn = not _is_upright(e, no) and not photo["standing"]
        return Seen(g, photo, body.result(), head, Later(lambda: cut_out(g, turn)))


def see_early(photo):
    """사진 한 장을 미리 읽어 둔다"""
    see(reader.open_image(photo))


def _see_all(images):
    """사진들을 같이 읽는다. 멈추라고 하면 아직 안 읽은 사진은 그만두고, 읽던 사진은 뒤에서 마저 읽는다. 그 답은 다음에 다시 쓴다"""
    team = models.team(len(images))
    try:
        reading = [team.submit(see, image) for image in images]
        while wait(reading, timeout=0.1).not_done:
            check()
        return [one.result() for one in reading]
    finally:
        team.shutdown(wait=False, cancel_futures=True)


def read(images):
    """사진들(이름 → RGB)에서 만들 때 필요한 것을 모두 읽는다 → Job. 강아지가 없으면 None"""
    dino_model()  # 여러 사진이 같이 불러오지 않게 먼저 부른다
    seen = {n: one for n, one in zip(images, _see_all(images.values())) if one is not None}
    if not seen:
        return None
    out = dict(photos={n: one.photo for n, one in seen.items()})
    V = {n: one.body for n, one in seen.items()}
    H = {n: one.head for n, one in seen.items() if one.head is not None}
    S = {n: models.match_texts(v, G) for n, v in V.items()}
    Sh = {n: models.match_texts(v, G) for n, v in H.items()}
    trust = {n: photo["trust"] for n, photo in out["photos"].items()}

    def mean(told):
        """사진마다의 값(이름 → 값)을 믿는 만큼 섞는다"""
        return float(np.average(list(told.values()), weights=[trust[n] for n in told]))

    m = {
        k: mean({n: s[k] for n, s in S.items()})
        + (mean({n: s[k] for n, s in Sh.items()}) * 0.6 if Sh else 0)
        for k in G
    }
    out["breeds"] = sorted(m.items(), key=lambda x: -x[1])[:12]
    out["ask"] = {
        q: {
            k: mean(
                {
                    n: models.match_texts(v, {k: t_})[k]
                    for n, v in ((H or V) if q == "ear" else V).items()
                }
            )
            for k, t_ in A.items()
        }
        for q, A in ASK.items()
    }
    out["white"] = mean(
        {n: versus(v, WHT, SOL) for n, v in V.items()}
    )  # 흰 털이 있는 강아지인지(흰색 맞춤을 할지)
    out["merle"] = mean({n: versus(v, MERLE, NOT_MERLE) for n, v in V.items()})
    out["solid"] = mean({n: versus(v, ONE, TWO) for n, v in V.items()})
    out["curly"] = mean(
        {n: versus(v, CURLY, BRUSHED) for n, v in V.items()}
    )  # 온몸이 한 색인지, 털이 곱슬인지
    out["ball"] = mean({n: versus(v, BALL, HANGING) for n, v in H.items()}) if H else None
    out["hair"] = mean({n: hair.seen(v, H.get(n)) for n, v in V.items()})
    names = {n: models.match_texts(v, {t: (t,) for t in SHADE}) for n, v in V.items()}
    out["shade"], out["one"], out["neutral"], out["black"] = shade(
        {t: mean({n: q[t] for n, q in names.items()}) for t in SHADE}
    )
    return Job(
        images={n: one.dog.image for n, one in seen.items()},
        found={n: one.dog for n, one in seen.items()},
        read=out,
        cut={n: one.cut for n, one in seen.items()},
    )
