"""옷판의 네 가장자리 사이를 나누고, 옷 겉면에 감을 그림의 규격을 적는다.

그림의 가로는 배 가운데 → 등 가운데 → 배 가운데(왼쪽이 강아지의 왼쪽), 세로는 목 끝 → 밑단이다.
화면 코드(frontend/src/components/dog-3d/clothes/wrap.js)가 같은 규격으로 읽는다.
"""

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter, label

from photo import to_lab

WIDTH, HEIGHT = 1280, 768
EDGE = 0.012  # 윤곽선에서 이만큼 안쪽을 읽는다. 배경이 묻지 않는다


def along(line, t):
    """꺾은선을 매끈하게 따라간 자리. t = 처음 0 ~ 끝 1(길이로 잰다)"""
    line = np.asarray(line, float)
    if len(line) > 2:  # 모서리를 둥글린다
        fine = [line[0]]
        for a, b, c in zip(line, line[1:], line[2:]):
            p, q = b + (a - b) * 0.3, b + (c - b) * 0.3
            s = np.linspace(0, 1, 6)[:, None]
            fine.extend((1 - s) ** 2 * p + 2 * s * (1 - s) * b + s**2 * q)
        line = np.array([*fine, line[-1]])
    far = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
    return np.stack([np.interp(np.asarray(t) * far[-1], far, line[:, k]) for k in (0, 1)], -1)


def length(line):
    return float(np.hypot(*np.diff(np.asarray(line, float), axis=0).T).sum())


def inside(neck, back, hem, belly, u, q):
    """네 가장자리 사이의 자리(쿤스 곡면). u = 목 0 ~ 밑단 1, q = 등 0 ~ 배 1"""
    u, q = np.broadcast_arrays(u, q)
    a, b = u[..., None], q[..., None]
    corners = (1 - a) * (1 - b) * neck[0] + (1 - a) * b * neck[-1] + a * (1 - b) * hem[0] + a * b * hem[-1]
    return (
        (1 - b) * along(back, u)
        + b * along(belly, u)
        + (1 - a) * along(neck, q)
        + a * along(hem, q)
        - corners
    )


def read(photo, where):
    return cv2.remap(
        photo,
        where[..., 0].astype("f4"),
        where[..., 1].astype("f4"),
        cv2.INTER_AREA if photo.shape[0] > 1600 else cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_REPLICATE,
    )


def quilt_map(sheet, seam, chest_cm):
    """누빈 옷에서 박음질이 눌린 골을 찾아 솜이 부푼 높이(0~9)를 적는다. 줄이 휘거나 비스듬해도 된다(wrap.js의 readRelief)."""
    cols, rows = 160, 96
    small = cv2.resize(sheet[seam:], (cols * 4, rows * 4), interpolation=cv2.INTER_AREA)
    light = to_lab(small)[..., 0]
    yy, xx, xy = (gaussian_filter(light, 1.6, order=o) for o in ((2, 0), (0, 2), (1, 1)))
    ridge = (yy + xx) / 2 + np.sqrt(((yy - xx) / 2) ** 2 + xy**2)  # 가늘고 어두운 줄일수록 크다
    sure, maybe = ridge > np.percentile(ridge, 96.5), ridge > np.percentile(ridge, 91)
    parts, count = label(maybe, np.ones((3, 3)))
    keep = np.zeros(count + 1, bool)
    for n in np.unique(parts[sure])[1:]:
        y, x = np.nonzero(parts == n)
        keep[n] = max(np.ptp(y), np.ptp(x)) > cols * 0.45  # 짧은 주름은 박음질이 아니다
    lines = keep[parts]
    if lines.mean() < 0.004:
        return None
    far = distance_transform_edt(~lines) * chest_cm / (cols * 4)
    part = np.clip(far / 2.2, 0, 1)  # 박음질에서 2.2cm 떨어지면 다 부푼다
    high = cv2.resize(np.sqrt(1 - (1 - part) ** 2.2).astype("f4"), (cols, rows), interpolation=cv2.INTER_AREA)
    return {"cols": cols, "map": "".join(map(str, np.round(high * 9).astype(int).ravel()))}


def fill_sizes(sizes, share):
    """사이즈표에 등 길이나 목둘레가 없으면 사진의 비율로 채운다."""
    for size in sizes:
        size.setdefault("backCm", round(size["chestCm"] * share["back"], 1))
        size.setdefault("neckCm", round(size["chestCm"] * share["neck"], 1))
        size.setdefault("bellyCm", round(size["backCm"] * share["belly"], 1))
    return sizes


def fabric_of(sheet, seam, size, arm):
    """tube.js가 그림을 겉면의 비율로 바로 읽게 적는다(wrap)."""
    height, width = sheet.shape[:2]
    start = round(seam / height, 4)
    return {
        "wrap": {"arm": arm} if arm else {},
        "graded": True,
        "neckCm": size["neckCm"],
        "chestCm": size["chestCm"],
        "backCm": size["backCm"],
        "aroundCm": size["chestCm"],
        "seam": start,
        "end": 1.0,
        "bodyCm": size["backCm"],
        "motifCm": round(size["backCm"] * 0.9, 1),
    }
