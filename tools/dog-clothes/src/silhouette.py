"""사진 속 옷의 윤곽을 재는 도구. 자리는 모두 사진의 0~1이고, hand는 "left"나 "right"다."""

import cv2
import numpy as np

GARMENT = "body", "hood", "collar", "sleeve_left", "sleeve_right", "leg_left", "leg_right", "skirt", "inside"
ROOM = 0.012  # 네모보다 이만큼 넓게 남긴다
LIMB = 0.08  # 윤곽이 갑자기 옷 폭의 이만큼 넓어지면 다리가 시작된 것이다
WAIST = 0.02  # 윤곽이 위아래보다 옷 폭의 이만큼 들어가야 잘록한 것으로 본다


class Silhouette:
    def __init__(self, picture):
        self.picture = picture
        self.size = np.array(picture.deep.shape[::-1], float)  # 가로, 세로(px)
        found = cv2.findContours(np.uint8(picture.deep > 0), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]
        loop = max(found, key=cv2.contourArea)
        self.mask = cv2.fillPoly(np.zeros(picture.deep.shape, np.uint8), [loop], 1) > 0
        self.rim = loop[:, 0] / self.size
        self.left, self.top = self.rim.min(0)
        self.right, self.low = self.rim.max(0)
        self.wide, self.tall = self.right - self.left, self.low - self.top

    def edge(self, y, hand):
        """높이 y에서 옷의 왼쪽(오른쪽) 끝 x"""
        row = np.where(self.mask[self._pixel(y, 1)])[0]
        return (row[0] if hand == "left" else row[-1]) / self.size[0]

    def beside(self, y, hand):
        """높이 y에서 옷의 왼쪽(오른쪽) 끝에 있는 점"""
        return np.array([self.edge(y, hand), y])

    def end(self, x, low=True):
        """가로 자리 x에서 옷의 아래(위) 끝 y"""
        column = np.where(self.mask[:, self._pixel(x, 0)])[0]
        return (column[-1] if low else column[0]) / self.size[1]

    def middle(self, y):
        return np.array([(self.edge(y, "left") + self.edge(y, "right")) / 2, y])

    def off(self, spot):
        """점이 윤곽에서 떨어진 거리(가로의 비율)"""
        return np.hypot(*((self.rim - spot) * [1, self.size[1] / self.size[0]]).T).min()

    def onto(self, spot, hand):
        """점을 윤곽 위로 옮긴다. 가까운 윤곽이 없으면 같은 높이의 끝으로 보낸다."""
        far = np.hypot(*((self.rim - spot) * [1, self.size[1] / self.size[0]]).T)
        if far.min() < 0.03 * self.wide or spot[1] < self.top + 0.03 * self.tall:
            return self.rim[far.argmin()].copy()
        return self.beside(float(np.clip(spot[1], self.top, self.low)), hand)

    def corner(self, hand, steep=1):
        """아래쪽 구석: 비스듬한 쪽으로 가장 멀리 나간 점. steep이 음수면 위쪽이고, 클수록 가운데에 가깝다."""
        across, down = ((self.rim - [self.left, self.top]) / [self.wide, self.tall]).T
        return self.rim[(steep * down + (across if hand == "right" else -across)).argmax()].copy()

    def legs_from(self):
        """양옆으로 뻗은 다리가 시작되는 높이. 없으면 None"""
        rows = np.linspace(self.top + 0.4 * self.tall, self.low - 0.02 * self.tall, 200)
        starts = []
        for hand, way in (("left", -1), ("right", 1)):
            out = np.array([way * self.edge(y, hand) for y in rows])
            jumps = np.where(out[6:] - out[:-6] > LIMB * self.wide)[0]
            starts += [rows[i] for i in jumps[:1]]
        return min(starts, default=None)

    def waist(self, y, hand, boxes):
        """치마가 높이 y쯤에서 옆으로 퍼지기 직전의 점. 소매가 있으면(boxes) 그 아래에서 찾는다."""
        way = -1 if hand == "left" else 1
        sleeve = boxes[f"sleeve_{hand}"][3] + 0.02 * self.tall if f"sleeve_{hand}" in boxes else 0
        rows = np.linspace(min(y, max(y - 0.25 * self.tall, sleeve)), y + 0.02 * self.tall, 60)
        out = np.array([way * self.edge(row, hand) for row in rows])
        spread = np.where(out[5:] - out[:-5] > 0.03 * self.wide)[0]
        return self.beside(rows[spread[0]] if len(spread) else y, hand)

    def flares(self):
        """옷의 아래쪽이 치마처럼 양옆으로 퍼지는지"""
        rows = np.linspace(self.top + 0.5 * self.tall, self.top + 0.95 * self.tall, 90)
        out = [
            np.array([way * self.edge(y, hand) for y in rows]) for hand, way in (("left", -1), ("right", 1))
        ]
        return all((side[8:] - side[:-8]).max() > 0.03 * self.wide for side in out)

    def pinch(self, box):
        """box(모자나 털 카라) 아래에서 윤곽이 잘록해지는 두 점. 잘록하지 않으면 None"""
        _, top, _, low = box
        rows = np.arange(self.top, min(low + 0.3 * self.tall, self.low), 1 / self.size[1])
        near = (rows > top + 0.35 * (low - top)) & (rows < low + 0.04 * self.tall)
        if not near.any():
            return None
        ends = []
        for hand, way in (("left", -1), ("right", 1)):
            out = np.array([way * self.edge(y, hand) for y in rows])
            at = np.where(near)[0][out[near].argmin()]
            if min(out[: at + 1].max(), out[at:].max()) - out[at] < WAIST * self.wide:
                return None
            ends.append(self.beside(rows[at], hand))
        return ends

    def change(self, line):
        """선을 가로질러 색이 바뀌는 세기. 점마다 0~1"""
        line = np.asarray(line) * self.size
        along = np.gradient(line, axis=0)
        along /= np.maximum(1e-6, np.hypot(*along.T))[:, None]
        spots, strong = np.float32(line)[None], 0
        for across, down in self.picture.slopes:
            slope = [
                cv2.remap(part, spots, None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[0]
                for part in (across, down)
            ]
            strong = strong + np.linalg.norm(slope[0] * along[:, 1:] - slope[1] * along[:, :1], axis=1)
        return np.tanh(strong / 14)

    def _pixel(self, spot, axis):
        first, last = (self.left, self.right) if axis == 0 else (self.top, self.low)
        return round(float(np.clip(spot, first, last)) * self.size[axis])


def drop_labels(picture, parts, told):
    """사진에 적힌 글자나 치수 선이 옷의 윤곽에 붙어 있으면 떼어 낸다.

    parts = AI가 둘러싼 네모 [(이름, [왼쪽, 위, 오른쪽, 아래])]. 옷의 네모들 안쪽만 옷으로 남긴다.
    """
    names = {name for name, _ in parts}
    mine = [box for name, box in parts if name in GARMENT and (box > -0.05).all() and (box < 1.05).all()]
    if "body" not in names or not mine:
        return
    left, top = np.min(mine, 0)[:2]
    right, low = np.max(mine, 0)[2:]
    # 있다고 한 부품에 네모가 없으면 그 부품이 뻗은 쪽은 자르지 않는다
    if (
        (told["sleeves"] and not names & {"sleeve_left", "sleeve_right"})
        or (told["legs"] and not names & {"leg_left", "leg_right"})
        or told["skirt"] != "none"
    ):
        left, right = -1, 2
    if told["hood"] != "none" and "hood" not in names:
        top = -1
    if told["skirt"] != "none" or told["legs"]:
        low = 2
    height, width = picture.deep.shape
    down, across = np.mgrid[:height, :width] / np.array([height, width])[:, None, None]

    def inside(box):
        return (
            (across > box[0] - ROOM)
            & (across < box[2] + ROOM)
            & (down > box[1] - ROOM)
            & (down < box[3] + ROOM)
        )

    keep = inside((left, top, right, low))
    body = next(box for name, box in parts if name == "body")
    for name, box in parts:
        if name == "drawn":
            shared = np.minimum(box[2:], body[2:]) - np.maximum(box[:2], body[:2])
            if shared.min() < 0 or shared.prod() < 0.5 * np.prod(box[2:] - box[:2]):
                keep &= ~inside(box) | inside(body)
    picture.deep[~keep] = np.minimum(picture.deep[~keep], -1)
