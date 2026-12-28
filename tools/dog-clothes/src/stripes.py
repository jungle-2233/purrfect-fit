"""가로줄 무늬가 옆선과 가슴에서 끊기지 않게 줄을 맞춘다."""

import cv2
import numpy as np
from scipy.ndimage import gaussian_filter1d

from photo import to_lab
from surface import HEIGHT, WIDTH


def striped(back):
    """등판의 양쪽 가장자리에 가로줄이 있는지. 가장자리의 줄이 안쪽으로 가면서 그대로 되풀이되면 줄무늬로 본다. 휘어진 줄은 조금씩 밀려 있으므로 밀어 가며 견준다"""
    near, step, reach, rows = WIDTH // 28, WIDTH // 28, 30, 240
    found = []
    for part in (back, back[:, ::-1]):
        lines = []
        for n in range(3):
            line = gaussian_filter1d(
                to_lab(
                    cv2.resize(
                        part[:, n * step : n * step + near].copy(), (4, rows), interpolation=cv2.INTER_AREA
                    )
                ).mean(1),
                1,
                0,
            )
            lines.append(line - gaussian_filter1d(line, 25, 0))
        for a, b in zip(lines, lines[1:]):
            a = a[reach:-reach]
            others = [b[reach + k : rows - reach + k] for k in range(-reach, reach + 1)]
            found.append(max((a * c).sum() / (np.linalg.norm(a) * np.linalg.norm(c) + 1e-6) for c in others))
    return min(found) > 0.8


def slide(a, b, reach, strong=5, most=0.75):
    """a의 줄마다 같은 무늬가 b에서 몇 줄 아래에 있는지. a, b = 줄마다의 색. 무늬가 strong보다 옅거나, 옮겨도 차이가 원래의 most배보다 줄지 않으면 0"""
    rows = len(a)
    a, b = (
        a - gaussian_filter1d(a, 25, 0),
        b - gaussian_filter1d(b, 25, 0),
    )  # 넓은 그늘의 차이는 빼고 무늬만 본다
    gap = np.full((rows, 2 * reach + 1), 1e3)
    for k in range(-reach, reach + 1):
        y = np.arange(rows) + k
        on = (y >= 0) & (y < rows)
        gap[on, k + reach] = np.linalg.norm(a[on] - b[y[on]], axis=1) + 0.05 * abs(k)
    total, back_to = gap.copy(), np.zeros(gap.shape, int)
    for y in range(1, rows):  # 이웃한 줄끼리는 한 칸까지만 어긋난다
        before = np.stack(
            [np.r_[1e6, total[y - 1, :-1]] + 1.5, total[y - 1], np.r_[total[y - 1, 1:], 1e6] + 1.5]
        )
        back_to[y] = before.argmin(0) - 1
        total[y] += before.min(0)
    path = [int(total[-1].argmin())]
    for y in range(rows - 1, 0, -1):
        path.append(path[-1] + back_to[y, path[-1]])
    path = np.array(path[::-1]) - reach
    still, better = gap[:, reach].mean(), gap[np.arange(rows), path + reach].mean()
    contrast = np.linalg.norm(a, axis=1).mean()
    return (
        gaussian_filter1d(path.astype(float), 4)
        if contrast > strong and better < most * still
        else np.zeros(rows)
    )


def level(strip):
    """좁은 폭 안에서 기울어진 가로줄을 끝의 높이에 맞춰 눕힌다"""
    tall, wide = strip.shape[:2]
    rows, part = 240, max(2, wide // 4)
    a, b = [
        gaussian_filter1d(
            to_lab(cv2.resize(np.ascontiguousarray(end), (4, rows), interpolation=cv2.INTER_AREA)).mean(1),
            1,
            0,
        )
        for end in (strip[:, :part], strip[:, -part:])
    ]
    line = np.arange(tall)
    lean = (
        np.interp(line / (tall - 1) * (rows - 1), np.arange(rows), gaussian_filter1d(slide(a, b, 10), 10))
        * tall
        / rows
        / (wide - part)
    )
    x, y = np.meshgrid(np.arange(wide, dtype="f4"), line.astype("f4"))
    return cv2.remap(
        np.ascontiguousarray(strip),
        x,
        np.float32(y + lean[:, None] * (x - part / 2)),
        cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_REPLICATE,
    )


def wrap_stripes(panel):
    """가로줄 옷의 배판. 등판의 오른쪽 끝에서 왼쪽 끝까지 줄이 곧게 이어지게 두 끝의 줄 사이를 서서히 옮겨 간다. 되접으면 휘어진 줄이 지그재그가 된다"""
    near, rows, tall = WIDTH // 28, 240, len(panel)
    ends = [level(panel[:, ::-1][:, :near]).astype("f4"), level(panel[:, :near]).astype("f4")]
    a, b = [
        gaussian_filter1d(
            to_lab(cv2.resize(np.uint8(end), (4, rows), interpolation=cv2.INTER_AREA)).mean(1), 1, 0
        )
        for end in ends
    ]
    line = np.arange(tall)
    far = np.interp(line / (tall - 1) * (rows - 1), np.arange(rows), slide(a, b, 11)) * tall / rows
    out = np.zeros((tall, WIDTH // 2, 3), "f4")
    for j in range(WIDTH // 2):
        t = j / (WIDTH // 2 - 1)
        k = near - 1 - abs(j % (2 * near - 2) - (near - 1))  # 옷감의 결은 끝의 좁은 폭을 되접어 쓴다
        from_a = np.interp(line, np.maximum.accumulate(line + t * far), line)
        for end, at, weight in (
            (ends[0], from_a, 1 - t),
            (ends[1], from_a + far[np.clip(from_a, 0, tall - 1).astype(int)], t),
        ):
            at = np.clip(at, 0, tall - 1.001)
            i, f = at.astype(int), (at % 1)[:, None]
            out[:, j] += weight * (end[i, k] * (1 - f) + end[i + 1, k] * f)
    return np.uint8(np.clip(out, 0, 255))


def match_rows(belly, back, seam):
    """옆선에서 등판과 배판의 가로줄 무늬가 이어지게 배판의 줄을 조금씩 옮긴다. 두 사진은 찍은 거리와 기울기가 조금씩 다르다"""
    lined = striped(back[seam:])
    rows, reach, near = 240, 22, WIDTH // 28
    strip = lambda part: gaussian_filter1d(
        to_lab(cv2.resize(part, (4, rows), interpolation=cv2.INTER_AREA)).mean(1), 1, 0
    )
    lines = np.arange(HEIGHT - seam) / (HEIGHT - seam - 1) * (rows - 1)
    moved = []
    for a, b in ((back[seam:, -near:], belly[seam:, :near]), (back[seam:, :near], belly[seam:, -near:])):
        moved.append(slide(strip(a), strip(b), reach, *(() if lined else (12, 0.6))))
    if not np.any(moved):
        return belly
    shift = [np.interp(lines, np.arange(rows), path) * (HEIGHT - seam - 1) / (rows - 1) for path in moved]
    q = np.linspace(0, 1, belly.shape[1])[None]
    if not lined:  # 줄무늬가 아니면 어깨에 걸친 끈만 잇는다. 아래쪽의 글자나 가운데의 라벨까지 옮기면 번진다
        shift = [v * np.clip(2.4 - np.arange(len(v)) / len(v) / 0.14, 0, 1) for v in shift]
    left, right = (
        (1 - q, q)
        if lined
        else (np.clip(1 - v / 0.35, 0, 1) ** 2 * (1 + 2 * np.clip(v / 0.35, 0, 1)) for v in (q, 1 - q))
    )
    y = np.arange(HEIGHT - seam)[:, None] + shift[0][:, None] * left + shift[1][:, None] * right
    x = np.broadcast_to(np.arange(belly.shape[1]), y.shape)
    out = belly.copy()
    out[seam:] = cv2.remap(
        belly[seam:], x.astype("f4"), y.astype("f4"), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
    )
    return out
