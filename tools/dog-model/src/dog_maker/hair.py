"""사진에 보이는 털이 견종의 보통 털보다 얼마나 길거나 짧은지. 같은 견종도 기르거나 깎고, 믹스견의 털은 닮은 견종과 다르다.
강아지 410마리를 3D로 만들어 사진과 3D의 털 길이를 같은 자(check/ruler.py)로 잰 뒤, 그 차이를 사진의 특징(SigLIP)에서 맞힌 식이다."""

from pathlib import Path

import numpy as np

from .table import T

KNOWN = dict(np.load(Path(__file__).parent / "data" / "hair_w.npz"))
KINDS = ["smooth", "dense", "long", "wavy", "curly", "wire"]
MOST = 1.1  # 아무리 달라도 e의 1.1제곱(3배)까지만 고친다
LONGEST = 0.060  # 몸 털이 이보다 길어지게는 늘이지 않는다(m). 원래 긴 견종은 1.3배까지. 강아지 때의 보송한 털을 아주 긴 털로 읽기도 한다
PLUSH = 0.0205  # 이보다 긴 매끈한 털은 시바견처럼 빽빽한 털로 심는다(몸 털, m). 빽빽한 털은 같은 길이라도 더 길어 보인다
THIN = 0.7  # 빽빽한 털은 이보다 짧게 깎지 않는다. 짧으면 살이 비쳐 벗어진 것처럼 보인다
BODY, FACE, EAR, TAIL = (
    (0, 1, 2, 3, 8),
    (4, 5, 6),
    7,
    8,
)  # L의 차례: 몸, 목, 다리, 발, 꼬리 / 이마, 콧등, 볼과 턱 / 귀


def seen(body, head):
    """사진 한 장의 특징(온몸, 머리) → 털 길이 점수. 머리를 못 봤으면 온몸으로 대신한다"""
    unit = lambda v: np.asarray(v, float).ravel() / np.linalg.norm(v)
    both = np.r_[unit(body), unit(body if head is None else head)]
    return float((both - KNOWN["mu"]) @ KNOWN["w"] + KNOWN["b"])


def times(score, coat):
    """품종의 털(coat)이 몇 배여야 사진처럼 보이는지"""
    body, neck = (np.log(np.mean(coat["L"][i])) for i in (0, 1))
    about = [coat["type"] == kind for kind in KINDS]
    about += [coat.get("round", 0) == 1, coat.get("round", 0) == 2, body + 4.0, neck + 3.5]
    return float(np.exp(np.clip(score + np.dot(about, KNOWN["kind"]), -MOST, MOST)))


def grown(coat, score):
    """사진에서 본 길이로 고친 털. 둥글게 깎은 머리와 얼굴은 윤곽에서 따로 재므로 그대로 두거나 조금만 고친다"""
    usual = float(np.mean(coat["L"][0]))
    k = min(times(score, coat), max(1.3, LONGEST / usual))
    long = usual * k
    if coat["type"] == "smooth" and long > PLUSH:
        coat = T["shiba inu"]["coat"]
        k = long / float(np.mean(coat["L"][0]))
    if coat["type"] == "dense":
        k = max(k, THIN)
    face = 1.0 if coat.get("round") else k**0.5
    by = {**dict.fromkeys(BODY, k), **dict.fromkeys(FACE, face), EAR: k**0.5}
    if coat.get("round"):  # 몸은 짧게 깎아도 꼬리의 긴 털은 남긴다
        by[TAIL] = max(k, 1.0)
    return {**coat, "L": [(np.array(v, float) * by[i]).tolist() for i, v in enumerate(coat["L"])]}
