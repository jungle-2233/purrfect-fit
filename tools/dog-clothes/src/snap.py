"""대강 짚은 선을 사진 속 실제 가장자리와 솔기에 맞춘다.

AI가 짚은 점은 옷 크기의 2~4%쯤 어긋난다. 선을 옆으로 조금씩 옮겨 가며 색이 가장 크게 바뀌는 자리를 찾는다.
"""

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter1d

from cutout import cut
from photo import to_lab

EDGES = ("neck", "right", "hem", "left")
SIZE = 640  # 옷의 긴 쪽을 이 크기로 맞춰서 잰다(px)
POINTS = 60  # 가장자리 하나를 나누는 점의 수
ROUNDS = ((0.05, 1.0), (0.02, 0.6))  # (옮길 수 있는 거리 = 옷 크기의 비율, 처음 자리에 머무는 힘)


def resample(line, count):
    line = np.asarray(line, float)
    far = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
    at = np.linspace(0, far[-1], count)
    return np.stack([np.interp(at, far, line[:, k]) for k in (0, 1)], -1)


class Picture:
    """옷의 크기를 맞춘 사진과, 자리마다 가장자리의 세기"""

    def __init__(self, photo):
        mask = cut(photo)
        rows, columns = np.where(mask)
        wide = max(np.ptp(rows), np.ptp(columns)) if len(rows) else max(photo.shape[:2])
        self.scale = SIZE / wide
        way = cv2.INTER_AREA if self.scale < 1 else cv2.INTER_CUBIC
        small = cv2.resize(photo, None, fx=self.scale, fy=self.scale, interpolation=way)
        mask = cv2.resize(mask, small.shape[1::-1], interpolation=cv2.INTER_NEAREST)
        self.size = np.array(photo.shape[1::-1], float)  # 원래 사진의 가로, 세로
        lab = to_lab(small) * np.float32([0.7, 1.4, 1.4])
        self.slopes = []
        for blur, weight in ((1.5, 1.0), (5.0, 1.2)):
            soft = cv2.GaussianBlur(lab, (0, 0), blur)
            self.slopes.append(
                [weight * cv2.Sobel(soft, cv2.CV_32F, *way, ksize=3) / 8 * blur for way in ((1, 0), (0, 1))]
            )
        inner, outer = distance_transform_edt(mask), distance_transform_edt(1 - mask)
        self.deep = (inner - outer).astype("f4")  # 옷 안쪽이 +
        soft = cv2.GaussianBlur(self.deep, (0, 0), 3)
        self.outward = [cv2.Sobel(soft, cv2.CV_32F, *way) for way in ((1, 0), (0, 1))]

    def fit(self, loop, reach, pull, rim=1.2):
        """닫힌 선 loop(px)를 직각 방향으로 reach 안에서 옮긴다. 이웃한 점끼리는 비슷하게 옮긴다."""
        most = reach * SIZE
        shifts = np.arange(-most, most + 0.1, SIZE * 0.0035)
        calm = np.stack([gaussian_filter1d(loop[:, k], 2, mode="wrap") for k in (0, 1)], 1)
        along = np.roll(calm, -2, 0) - np.roll(calm, 2, 0)
        along /= np.maximum(1e-6, np.hypot(*along.T))[:, None]
        aside = np.stack([along[:, 1], -along[:, 0]], 1)
        spots = loop[:, None] + shifts[None, :, None] * aside[:, None]

        strong = 0
        for across, down in self.slopes:
            change = _at(across, spots) * aside[:, None, :1] + _at(down, spots) * aside[:, None, 1:]
            strong = strong + np.linalg.norm(change, axis=-1)
        # 옷의 윤곽은 이 선과 나란한 곳에서만 붙인다
        outward = np.stack([_at(part, spots) for part in self.outward], -1)
        outward /= np.maximum(1e-6, np.linalg.norm(outward, axis=-1))[..., None]
        border = (
            np.exp(-((_at(self.deep, spots) / (0.008 * SIZE)) ** 2))
            * np.abs((outward * aside[:, None]).sum(-1)) ** 3
        )
        cost = pull * (shifts / most) ** 2 - np.tanh(strong / 14) - rim * border
        shift = shifts[_smooth_path(cost)]
        return loop + gaussian_filter1d(shift, 1.2, mode="wrap")[:, None] * aside

    def fit_face(self, face):
        """옷판의 네 가장자리(0~1)를 맞춘다."""
        scale = self.size * self.scale
        lines = [resample(np.array(face[name]) * scale, POINTS) for name in EDGES]
        loop = np.vstack([lines[0], lines[1], lines[2][::-1], lines[3][::-1]])
        for reach, pull in ROUNDS:
            loop = self.fit(loop, reach, pull)
        neck, right, hem, left = [loop[i * POINTS : (i + 1) * POINTS] / scale for i in range(4)]
        out = {"neck": neck, "right": right, "hem": hem[::-1], "left": left[::-1]}
        for a, b, i, j in (
            ("neck", "left", 0, 0),
            ("neck", "right", -1, 0),
            ("hem", "left", 0, -1),
            ("hem", "right", -1, -1),
        ):
            out[a][i] = out[b][j] = (out[a][i] + out[b][j]) / 2
        return out

    def fit_spot(self, shape):
        """몸판을 덮은 것(소매, 구멍)의 테두리(0~1)를 맞춘다."""
        scale = self.size * self.scale
        closed = np.array([*shape, shape[0]], float) * scale
        count = int(np.hypot(*np.diff(closed, axis=0).T).sum() / 9)
        loop = resample(closed, max(24, count) + 1)[:-1]
        return self.fit(loop, 0.035, 1.0, rim=0.8) / scale


def _at(image, spots):
    spots = np.float32(spots)
    return cv2.remap(image, spots[..., 0], spots[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def _smooth_path(cost, step=3, stiff=0.6):
    """닫힌 선의 점마다 고를 칸. 값이 작은 칸을 고르되 이웃한 점과 step칸 넘게 벌어지지 않는다."""
    count, wide = cost.shape
    cost = np.vstack([cost, cost[: count // 4]])  # 시작점에서도 이어지게 조금 더 돈다
    moves = np.arange(-step, step + 1)
    price = stiff * (np.abs(moves) / step) ** 1.5
    total, came = cost.copy(), np.zeros(cost.shape, int)
    for i in range(1, len(cost)):
        before = np.full((wide, len(moves)), 1e9)
        for j, move in enumerate(moves):
            at = np.arange(wide) + move
            on = (at >= 0) & (at < wide)
            before[on, j] = total[i - 1][at[on]] + price[j]
        best = before.argmin(1)
        total[i] += before[np.arange(wide), best]
        came[i] = np.arange(wide) + moves[best]
    path = [int(total[-1].argmin())]
    for i in range(len(cost) - 1, 0, -1):
        path.append(came[i][path[-1]])
    path = np.array(path[::-1])
    path[: count // 8] = path[count : count + count // 8]
    return path[:count]
