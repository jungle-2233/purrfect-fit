"""등판 사진을 펴서 몸을 한 바퀴 감는 무늬 그림을 만든다.

그림의 가로는 배 가운데 → 등 가운데 → 배 가운데, 세로는 목에서 밑단까지다.
배 쪽은 사진에 없으므로, 등판에서 글자와 그림이 없는 옷감을 찾아 이어 붙인다(짐작).
"""

import cv2
import numpy as np
from scipy.ndimage import gaussian_filter1d as soften

from photo import column_ends, edges, to_lab
from quilt import quilt

WIDTH, HEIGHT = 1024, 768
BELLY_FROM = 0.72  # 그림 가로의 이 자리부터 배 쪽 옷감을 이어 붙인다. 0.75 = 옆선
BELLY_FROM_SLEEVE = 0.75  # 소매가 있는 옷은 다리 구멍 테두리가 안 보여서 옆선까지 사진을 쓴다


class BackPanel:
    """사진 속 등판의 자리(px)"""

    def __init__(self, photo, mask, points):
        self.photo, self.mask, self.points = photo, mask, points
        self.lab = to_lab(photo)
        self.top, self.bottom, self.center = points["top"], points["bottom"], points["center"]
        self.tall = self.bottom - self.top
        self.inset = max(4, 0.012 * self.tall)  # 가장자리에서 배경이 묻지 않게 들여 읽는다
        self.collar = points["collar"]
        self.start = self.top + self.collar if self.collar else points["neckFront"]
        self.end = points["bottomCenter"] - self.inset
        self.length = self.end - self.start
        half = self._half_width()
        self.half = soften(half, 4)
        self.clean = np.minimum(soften(half * (1 - self._side_trim(half)), 5), half) - self.inset
        if points["sleeve"]:  # 소매와 몸통 사이로 배경이 비치는 자리를 피한다
            under = slice(points["sleeveRows"][0], points["sleeveRows"][1] + int(0.1 * self.tall))
            self.clean[under] -= 0.015 * self.tall
        self.widest = np.percentile(self.half[self.row(0.3) : self.row(0.75)], 90)
        self.hem_line = soften(column_ends(mask, missing=0)[1].astype(float), 3)

    def row(self, part):
        return self.top + int(part * self.tall)

    def _half_width(self):
        left, right = edges(self.mask)
        half = np.minimum(self.center - left, right - self.center).astype(float)
        if self.points["sleeve"]:  # 소매를 뺀 몸통의 옆선: 어깨와 소매 아래를 곧게 잇는다
            a = self.row(0.07)
            b = min(self.points["sleeveRows"][1] + int(0.03 * self.tall), self.row(0.86))
            half[a:b] = np.interp(np.arange(a, b), [a, b], [half[a], half[b]])
        half[: self.top + 6] = half[self.top + 6]
        half[self.bottom - 6 :] = half[self.bottom - 6]
        return half

    def _side_trim(self, half):
        """옆선에 보이는 다리 구멍 테두리처럼 옷감과 색이 다른 자리의 폭(옷 폭의 비율)"""
        none = np.zeros(len(half))
        if self.points["sleeve"]:
            return none
        rows = np.arange(self.row(0.2), self.row(0.85), 3)
        inner = [slice(int(self.center - 0.6 * half[y]), int(self.center + 0.6 * half[y]), 4) for y in rows]
        usual = main_colors(np.concatenate([self.lab[y, s] for y, s in zip(rows, inner)]), 8, 0.03)
        across = np.linspace(0.72, 0.985, 24)
        trim = none.copy()
        for y in range(self.row(0.12), self.row(0.9)):
            for side in (1, -1):
                columns = (self.center + side * half[y] * across).astype(int).clip(0, self.mask.shape[1] - 1)
                odd = color_gap(self.lab[y, columns], usual) > 26
                if odd.sum() >= 3:
                    trim[y] = max(trim[y], 1.02 - across[odd.argmax()])
        if (trim > 0.05).sum() <= 0.04 * self.tall:
            return none
        trim = cv2.dilate(trim.astype("f4")[:, None], np.ones((int(0.05 * self.tall), 1)))[:, 0]
        return np.minimum(trim, 0.35)

    def rows_at(self, across):
        """등 가운데(0)에서 옆선(1)까지, 등판이 시작하는 줄과 끝나는 줄"""
        x = across * self.widest * 0.97
        columns = np.arange(len(self.hem_line))
        hem = [np.interp(self.center + side * x, columns, self.hem_line) for side in (1, -1)]
        last = np.maximum(np.minimum(*hem), self.top + 0.72 * self.tall) - self.inset
        last = np.where(across < 0.05, self.end, last - 2 * self.inset * across**8)
        return self.start - self.neck_rise(across), last

    def neck_rise(self, across):
        """목선은 가운데가 파여 있다. 그 자리의 목선이 가운데보다 얼마나 위에 있는지"""
        if self.collar:
            return np.zeros_like(across)
        deep = self.start - (self.top + self.inset)
        return deep * across**2.2


def smooth_step(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def main_colors(colors, count, least):
    """자주 나오는 색. 전체의 least보다 적게 나오는 색은 뺀다."""
    _, tag, center = cv2.kmeans(colors, count, None, (3, 30, 0.5), 2, cv2.KMEANS_PP_CENTERS)
    return center[np.bincount(tag[:, 0], minlength=count) > least * len(colors)]


def color_gap(colors, palette):
    """가장 가까운 색과의 차이"""
    return np.linalg.norm(colors[..., None, :] - palette, axis=-1).min(-1)


def unwrap(photo, mask, points, size):
    """size: 사진 속 옷의 사이즈표 한 줄. 돌려주는 값: 무늬 그림, 옷 틀이 쓰는 비율(shape)"""
    panel = BackPanel(photo, mask, points)
    collar = round(panel.collar / (panel.collar + panel.length), 3)
    hem_band = points["hemBand"] / panel.length
    cm = size["backCm"] / panel.length  # 사진의 점 하나가 몇 cm인지
    # 옆으로 갈수록 천이 뒤로 말려 좁게 찍힌다. 사진 가운데의 무늬가 실제 크기로 나오게 그만큼 편다
    bend = float(np.clip((size["chestCm"] / 4 / (panel.widest * cm) - 1) / (np.pi / 2 - 1), 0, 1))

    # 줄무늬가 곧게 펴진 그림을 먼저 만들고, 휜 목선은 맨 나중에 맞춘다. lead = 목선보다 위에 있는 줄 수
    lead = round(float(panel.neck_rise(np.float64(1)) / panel.length * HEIGHT))
    texture = read_panel(panel, collar, hem_band, cm, bend, size["chestCm"], lead)
    texture, brightness = even_light(texture)
    texture, done = add_belly(panel, texture, collar, cm, brightness, size["chestCm"], lead)
    texture = curve_neck(panel, texture, lead)
    points["bellyBy"] = "옷감 이어 붙이기" if done else "등판 옆부분 되접기"

    first, last = panel.rows_at(np.linspace(0, 1, 9))
    along = np.linspace(panel.start, panel.end, 12)
    width = np.interp(along, np.arange(len(panel.half)), panel.half) / panel.widest
    shape = {
        "hem": ((last - first) / panel.length)
        .round(3)
        .tolist(),  # 등 가운데에서 옆선까지, 등 길이의 몇 배인지
        "width": width.clip(0, 1.05).round(3).tolist(),  # 목에서 밑단까지의 폭
        "collar": collar,
        "hemBand": round(hem_band, 3),
    }
    return texture, shape


def read_panel(panel, collar, hem_band, cm, bend, chest, lead):
    """그림의 자리마다 사진의 어디를 읽을지 정해서 읽는다."""
    points = panel.points
    down = np.arange(-lead, HEIGHT)[:, None] / (HEIGHT - 1)
    around = np.linspace(-1, 1, WIDTH)[None]
    turn = np.abs(around)  # 0 = 등 가운데, 0.5 = 옆선, 1 = 배 가운데
    on_back = turn < 0.5
    side = np.where(around < 0, -1, 1)
    across = np.minimum(turn * 2, 1)

    # 세로: 목선에서 밑단까지
    depth = (down - collar) / (1 - collar)
    band = points["hemBand"]
    y = np.minimum(panel.start + depth * panel.length, panel.end - (band and band + 2))
    if panel.collar:
        inner = points["neckFront"] + 1
        y = np.where(down < collar, inner + (panel.start - inner) * down / collar, y)
    else:
        neck = panel.start + max(points["neckBand"], 0.045 * panel.tall) + 3
        y = np.where(~on_back & (y < neck), 2 * neck - y, y)

    # 가로: 등은 옆선까지 펴고, 넘치는 자리와 배 쪽은 옷감 안쪽으로 되접는다
    lines = np.arange(len(panel.half))
    spread = (1 - bend) * across + bend * np.sin(across * np.pi / 2)
    calm = np.percentile(panel.clean[panel.row(0.2) : panel.row(0.8)], 12)
    x = np.where(on_back, spread * np.interp(y, lines, panel.half), calm - (turn - 0.5) * chest / 2 / cm)
    clean = np.interp(y, lines, panel.clean)
    most = np.where(on_back, np.maximum(clean, 20), np.minimum(clean, calm))
    least = np.where(on_back, 0, 0.6 * most)
    fold = np.abs((x - least) % (2 * (most - least)))
    fold = np.where(fold > most - least, 2 * (most - least) - fold, fold)
    x = np.where((x > most) | (x < least), least + fold, x)
    if points["neckBand"]:
        from_edge = (depth + lead / HEIGHT) * panel.length
        is_neck = ~on_back & (from_edge < points["neckBand"] + 1)
        y = np.where(is_neck, panel.start + from_edge, y)
        x = np.where(is_neck, np.abs(((turn - 0.5) * 4) % 2 - 1) * 0.4 * points["neckHalf"], x)

    if band:  # 밑단 띠는 모서리가 둥글지 않은 안쪽에서만 읽는다
        is_hem = depth > 1 - hem_band
        inside = np.where(on_back, 0.85 * across, np.abs(((turn - 0.5) * 6) % 2 - 1) * 0.55 + 0.3)
        y = np.where(is_hem, panel.rows_at(inside)[1] - (1 - depth) * panel.length, y)
        x = np.where(is_hem, inside * panel.widest, x)

    where = [np.broadcast_to(v, (HEIGHT + lead, WIDTH)).astype("f4") for v in (panel.center + side * x, y)]
    how = cv2.INTER_AREA if panel.length > HEIGHT else cv2.INTER_CUBIC
    return cv2.remap(panel.photo, *where, how, borderMode=cv2.BORDER_REFLECT)


def curve_neck(panel, texture, lead):
    """그림의 맨 윗줄이 휜 목선에 오게 한다. 목 가까이에서만 당겨서 그 아래의 줄무늬는 곧게 남는다."""
    if not lead:
        return texture
    turn = np.abs(np.linspace(-1, 1, WIDTH))
    rise = panel.neck_rise(np.minimum(turn * 2, 1)) / panel.length * HEIGHT
    row = np.arange(HEIGHT)[:, None]
    row = lead + row - rise[None] * (1 - smooth_step(row / (0.25 * HEIGHT)))
    column = np.broadcast_to(np.arange(WIDTH), row.shape)
    return cv2.remap(texture, column.astype("f4"), row.astype("f4"), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def even_light(texture):
    """사진 가장자리로 갈수록 어두워지는 그늘을 걷는다. 고친 그림과 가운데 밝기를 돌려준다."""
    light = cv2.cvtColor(texture, cv2.COLOR_BGR2GRAY).astype("f4")
    columns = np.median(light[HEIGHT // 5 : HEIGHT * 4 // 5], 0)
    quarter = WIDTH // 4
    parts = columns[:quarter], columns[quarter : 3 * quarter], columns[3 * quarter :]
    columns = np.concatenate([soften(part, 14) for part in parts])
    goal = np.median(columns[WIDTH * 2 // 5 : WIDTH * 3 // 5])
    gain = np.clip(goal / columns, 0.9, 1.35)
    return np.clip(texture * gain[None, :, None], 0, 255).astype(np.uint8), goal


def plain_fabric(panel):
    """등판에서 글자, 그림, 테두리가 없는 자리(1). 되풀이되는 무늬까지 뺀 자리도 함께 돌려준다."""
    rows = range(panel.row(0.2), panel.row(0.8), 3)
    spots = [(y, side * q) for y in rows for side in (1, -1) for q in np.linspace(0.62, 0.92, 14)]
    sample = np.array([panel.lab[y, int(panel.center + q * panel.half[y])] for y, q in spots])
    gap = color_gap(cv2.GaussianBlur(panel.lab, (0, 0), 1.2), main_colors(sample, 6, 0.035))
    odd = cv2.morphologyEx((gap > 20).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3)))

    usable = cv2.erode(panel.mask, np.ones((int(0.05 * panel.tall),) * 2))
    aside = np.abs(np.arange(usable.shape[1])[None] - panel.center)
    usable[aside > panel.half[:, None] * (0.8 if panel.points["sleeve"] else 0.88)] = 0
    usable[: int(panel.start + panel.points["neckBand"] + 0.06 * panel.tall)] = 0
    usable[int(panel.end - panel.points["hemBand"] - 0.03 * panel.tall) :] = 0
    without = usable * (cv2.dilate(odd, np.ones((9, 9))) == 0)
    odd[repeated(panel, odd)] = 0
    return usable * (cv2.dilate(odd, np.ones((9, 9))) == 0), without


def repeated(panel, odd):
    """물방울처럼 옷 여기저기에 되풀이되는 작은 무늬(True). 글자나 그림과 달리 옷감으로 본다."""
    _, tags, stats, middles = cv2.connectedComponentsWithStats(odd)
    least, most = (0.025 * panel.tall) ** 2, (0.12 * panel.tall) ** 2
    marks = [i for i in range(1, len(stats)) if least < stats[i, 4] < most and panel.mask[tags == i].all()]
    colors = {i: np.median(panel.lab[tags == i], 0) for i in marks}
    same = []
    for i in marks:
        like = [
            j
            for j in marks
            if np.linalg.norm(colors[i] - colors[j]) < 14 and 0.5 < stats[i, 4] / stats[j, 4] < 2
        ]
        spread = np.ptp(middles[like], axis=0) > (0.6 * panel.widest, 0.4 * panel.tall)
        if len(like) >= 6 and spread.all():
            same.append(i)
    return np.isin(tags, same)


def add_belly(panel, texture, collar, cm, brightness, chest, lead):
    """배 쪽 두 끝을 옷감 조각으로 채운다. 채웠는지도 돌려준다."""
    fabrics = plain_fabric(panel)
    grow_x = WIDTH / chest * cm
    grow_y = HEIGHT * (1 - collar) / panel.length
    fabric = cv2.resize(panel.photo, None, fx=grow_x, fy=grow_y, interpolation=cv2.INTER_CUBIC)
    light = cv2.GaussianBlur(cv2.cvtColor(fabric, cv2.COLOR_BGR2GRAY).astype("f4"), (0, 0), 60)
    even = (brightness / np.maximum(light, 30))[..., None] ** 0.5
    fabric = np.clip(fabric * even, 0, 255).astype(np.uint8)
    size = fabric.shape[1], fabric.shape[0]
    usable, plain = [cv2.resize(part, size, interpolation=cv2.INTER_NEAREST) for part in fabrics]

    neck_band, hem_band = panel.points["neckBand"], panel.points["hemBand"]
    seam = int(HEIGHT * collar)
    first = seam + (int(neck_band * grow_y) + 2 if neck_band else 0)
    last = lead + HEIGHT - (int(hem_band * grow_y) + 3 if hem_band else 0)
    shift = int(panel.start * grow_y) - seam - lead  # 무늬 그림의 줄 → 같은 높이인 옷감의 줄
    start = int(WIDTH * (BELLY_FROM_SLEEVE if panel.points["sleeve"] else BELLY_FROM))
    areas = [((first, last), usable, 5)] + ([((0, seam), plain, 3)] if collar else [])  # 목 띠에는 물방울을 넣지 않는다
    for rows, usable, seed in areas:
        for flip in (1, -1):  # 오른쪽 끝을 채우고, 뒤집어서 왼쪽 끝도 채운다
            pieces = [v[:, ::flip].copy() for v in (texture, fabric, usable)]
            filled = quilt(pieces[0], start, rows, *pieces[1:], seed + (flip < 0), shift)
            if filled is None:
                return texture, False
            texture = filled[:, ::flip].copy()
    if collar:  # 목 띠를 이은 자리의 박음질 그늘
        for side in np.s_[: WIDTH - start], np.s_[start:]:
            texture[seam : seam + 2, side] = texture[seam : seam + 2, side] * 0.82
    return texture, True
