"""털 색. 강아지만 오려낸 뒤 그늘진 털은 빼고 밝은 쪽 털에서 읽는다.

조명은 세 가지로 덜어 낸다. 모두 추정이라 실제 털 색과 조금 다를 수 있다.
1. 배경의 밝은 무채색(벽, 바닥 등)을 흰색으로 본다. 틀릴 수 있어서 일부만 고친다.
2. 강아지 털에는 푸른색과 초록색이 없으므로, 그렇게 보이면 조명 탓으로 보고 없앤다.
3. 그늘은 털을 어둡게만 만들므로, 여러 장이면 밝게 나온 쪽의 밝기를 쓴다.

시바견처럼 색 있는 털과 흰 털이 함께 있으면 둘을 나눠 읽는다. 섞어서 읽으면 칙칙한 중간색이 된다.
이때 부위별 색은 색 있는 털의 색이고, 흰 털의 색은 white에 따로 담는다.
흰 털이 차지하는 비율도 함께 돌려주어, 한 색 3D가 더 넓은 쪽 색을 고를 수 있게 한다.
"""

import numpy as np
from scipy.ndimage import distance_transform_edt

from .models import EARS, EYES, HIPS, NOSE, PAWS, SHOULDERS, Dog

PARTS = ("base", "back", "belly", "chest", "legs", "head", "muzzle", "tail", "ears")
KEYS = (*PARTS, "white")
WHOLE_BODY_VIEWS = ("front", "right", "left", "back")

LIT = (50, 90)  # 밝기 순서로 이 구간(%)의 털만 쓴다. 아래는 그늘, 위는 번쩍이는 털이다
MAX_CAST = 1.12  # 조명 색 보정 한계. 넘으면 벽지 색 같은 것을 조명으로 착각했을 수 있다
MAX_GAIN = 1.25  # 밝기 보정 한계
SAME = 9.0  # 바탕색과 이보다 덜 다르면 같은 색으로 본다. 그늘 때문에 생기는 차이다
SPREAD = 14.0  # 사진끼리 이보다 더 다르면 색을 정하지 않는다
MIN_PIXELS = 150
TONE_GAP = 0.27  # 색 있는 털과 흰 털의 채도(1 - 파랑÷빨강)가 이만큼은 달라야 두 색으로 본다
TONE_SHARE = 0.12  # 두 색이 각각 이만큼은 보여야 한다
DARK = 0.12  # 밝은 털의 이만큼보다 어두우면 검은 털로 본다
MAX_DARK = 0.25  # 검은 털이 이보다 많으면 채도로 나눌 수 없다
CREAM = 0.3  # 흰 털의 채도가 이보다 크면 노란 조명인지 크림색 털인지 알 수 없다
TOO_BRIGHT = 1.6  # 색 있는 털이 바탕보다 이만큼 넘게 밝으면 귀 안쪽 살이나 빛 번짐이다
# 초록이 파랑과 빨강 사이의 어디쯤인지. 털은 이 안에 있고, 벗어나면 조명 때문에 분홍빛이나 연두빛이 도는 것이다
DEEP_HUE = (0.28, 0.46)  # 색 있는 털
PALE_HUE = (0.4, 0.6)  # 흰 털
WHITE_LEVEL = 0.92  # 흰 털의 가장 밝은 성분. 흰 털의 밝기는 조명 때문에 알 수 없어 색감만 읽는다
SKIN_RED = 3.0  # 같은 사진의 다른 털보다 이만큼 붉으면 맨살이 비치는 것으로 본다
LAB_WEIGHT = (0.5, 1, 1)  # 밝기는 그늘 때문에도 달라지므로 색의 차이를 잴 때 절반만 친다
MAX_SKIN = 0.35  # 맨살이 이보다 많이 보이면 털 색으로 쓰지 않는다


def _linear(rgb: np.ndarray) -> np.ndarray:
    c = rgb / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


_LINEAR = _linear(np.arange(256.0))  # 사진의 색은 256가지뿐이라 미리 계산해 둔다


def _hex(linear: np.ndarray) -> str:
    c = np.clip(linear, 0, 1)
    rgb = np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)
    return "#" + "".join(f"{round(float(v) * 255):02x}" for v in rgb)


def _lab(linear: np.ndarray) -> np.ndarray:
    """사람 눈에 다르게 보이는 정도를 거리로 잴 수 있는 색 좌표(CIELAB)"""
    to_xyz = np.array(
        [[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]]
    )
    xyz = linear @ to_xyz.T / np.array([0.9505, 1.0, 1.089])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack(
        [116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1
    )


def _distance(a: np.ndarray, b: np.ndarray) -> float:
    """두 색의 차이"""
    return float(np.linalg.norm((_lab(a) - _lab(b)) * LAB_WEIGHT))


def _mean(pixels: np.ndarray) -> np.ndarray:
    """점마다 세 색의 평균. pixels.mean(-1)과 답이 같고 몇 배 빠르다"""
    red, green, blue = np.moveaxis(pixels, -1, 0)
    return (red + green + blue) / 3


def _light(dog: Dog) -> np.ndarray:
    """조명 색과 밝기를 되돌리는 배율(RGB). 기준으로 삼을 밝은 배경이 없으면 1"""
    away = distance_transform_edt(~dog.mask) > 0.02 * max(dog.mask.shape)
    background = _LINEAR[np.asarray(dog.image)[away]]
    if len(background) < 0.05 * dog.mask.size:
        return np.ones(3)
    red, green, blue = background.T
    most = np.maximum(np.maximum(red, green), blue)
    least = np.minimum(np.minimum(red, green), blue)
    grey = most - least < 0.25 * most
    clipped = most > 0.97
    usable = background[grey & ~clipped & (_mean(background) > 0.35)]
    if len(usable) < 0.01 * dog.mask.size:
        return np.ones(3)
    luminance = _mean(usable)
    bright = usable[luminance >= np.percentile(luminance, 90)]
    white = np.median(bright, axis=0)
    cast = np.clip(white.mean() / white, 1 / MAX_CAST, MAX_CAST)
    return cast * np.clip(0.9 / white.mean(), 1, MAX_GAIN)


def _fur_like(color: np.ndarray) -> np.ndarray:
    """푸르거나 초록빛인 색을 털에 있는 색(빨강 ≥ 초록 ≥ 파랑)으로 바꾼다. 밝기는 그대로 둔다."""
    red, green, blue = color
    if green > red:
        red = green = (red + green) / 2
    if blue > green:
        green = blue = (green + blue) / 2
        if green > red:
            red = green = blue = color.mean()
    return np.array([red, green, blue])


def _vivid(pixels: np.ndarray) -> np.ndarray:
    """채도. 흰색·회색은 0에 가깝고 황색·갈색은 1에 가깝다. 그늘져도 거의 그대로다."""
    return 1 - pixels[..., 2] / np.maximum(pixels[..., 0], 1e-4)


def _tones(pixels: np.ndarray) -> tuple[float, float] | None:
    """흰 털과 색 있는 털의 평균 채도. 한 가지 색이거나 검은 털이 많으면 None"""
    luminance = _mean(pixels)
    bright = np.percentile(luminance, 90)
    lit = _vivid(pixels[luminance > 0.35 * bright])
    if len(lit) < 2 * MIN_PIXELS or (luminance < DARK * bright).mean() > MAX_DARK:
        return None
    best, tones = 0.0, None
    for cut in np.arange(0.1, 0.8, 0.02):  # 두 무리의 차이가 가장 뚜렷한 자리에서 나눈다
        share = (lit < cut).mean()
        if TONE_SHARE < share < 1 - TONE_SHARE:
            low, high = float(lit[lit < cut].mean()), float(lit[lit >= cut].mean())
            clear = share * (1 - share) * (high - low) ** 2
            if clear > best:
                best, tones = clear, (low, high)
    return tones if tones and tones[1] - tones[0] > TONE_GAP else None


def _in_hue(color: np.ndarray, between: tuple[float, float]) -> np.ndarray:
    """초록과 파랑을 반대로 조금씩 옮겨 털에 있는 색감으로 되돌린다. 빨강과 전체 밝기는 그대로 둔다."""
    red, green, blue = _fur_like(color)
    if red - blue < 1e-3:
        return np.array([red, green, blue])
    want = np.clip((green - blue) / (red - blue), *between)
    move = (want * (red - blue) - (green - blue)) / (2 - want)
    return np.array([red, green + move, max(blue - move, 0.0)])


class _Fur:
    """사진 한 장의 털. 조명을 보정한 색과, 털이 아닌 곳을 뺀 자리를 갖고 있다."""

    def __init__(self, dog: Dog):
        self.dog = dog
        ys, xs = np.nonzero(dog.mask)
        self.size = float(np.hypot(np.ptp(ys), np.ptp(xs)))
        # 강아지가 들어가는 네모만 본다. 관절의 자리도 거기에 맞춘다
        top, left = max(ys.min() - 1, 0), max(xs.min() - 1, 0)
        part = slice(top, ys.max() + 2), slice(left, xs.max() + 2)
        self.mask = dog.mask[part]
        self.points = dog.points - np.array([left, top])
        self.white: np.ndarray | None = None  # 색 있는 털과 나눈 흰 털의 색
        self.white_share: float | None = None  # 두 색일 때 흰 털이 차지하는 비율(0~1)
        self.pixels = _LINEAR[np.asarray(dog.image)[part]] * _light(dog)
        self.rows, self.columns = np.indices(self.mask.shape)
        # 가장자리는 배경색이 섞이므로 안쪽만 쓴다
        self.fur = distance_transform_edt(self.mask) > 0.012 * self.size
        self.face = float(np.linalg.norm(self.points[1] - self.points[2]))
        for joint in (NOSE, *EYES):
            if dog.scores[joint] > 0.3:
                self.fur &= ~self.near(self.points[joint], max(0.02 * self.size, 0.22 * self.face))
        # 혀나 옷처럼 새빨간 곳
        red, green, blue = np.moveaxis(self.pixels, -1, 0)
        self.fur &= ~((red > 2.2 * green) & (red > 2.2 * blue) & (red > 0.15))
        whole = self.color()
        if whole is not None:
            self.pixels = self.pixels * (_fur_like(whole) / np.maximum(whole, 1e-3))

    def split(self) -> bool:
        """색 있는 털과 흰 털이 함께 있으면 fur에는 색 있는 털만 남기고 흰 털 색을 따로 둔다."""
        tones = _tones(self.pixels[self.fur])
        if tones is None:
            return False
        # 두 색이 섞여 자라는 경계는 빼고, 색이 또렷한 쪽만 쓴다
        vivid = _vivid(self.pixels)
        self.white_share = self._share(vivid < tones[0], vivid > tones[1])
        self.white = self.color(vivid < tones[0])
        self.both = self.fur
        self.fur = self.fur & (vivid > tones[1])
        return True

    def join(self) -> None:
        """나눴던 털을 다시 합친다."""
        self.fur, self.white, self.white_share = self.both, None, None

    def _share(self, pale: np.ndarray, deep: np.ndarray) -> float | None:
        """검은 털을 뺀 털 가운데 흰 털에 더 가까운 털의 비율. pale, deep은 두 색이 또렷한 자리다.

        흰 털에 바닥 색이 비치면 채도만으로는 갈색 털과 헷갈려서 밝기도 함께 본다.
        """
        luminance = _mean(self.pixels)
        counted = self.fur & (luminance >= DARK * np.percentile(luminance[self.fur], 90))
        if not (counted & pale).any() or not (counted & deep).any():
            return None
        lab = _lab(self.pixels) * LAB_WEIGHT
        to_white, to_colored = (
            np.linalg.norm(lab[counted] - np.median(lab[counted & area], axis=0), axis=-1)
            for area in (pale, deep)
        )
        return float((to_white < to_colored).mean())

    def near(self, point: np.ndarray, radius: float) -> np.ndarray:
        found = np.zeros(self.mask.shape, bool)
        x, y = point
        part = tuple(slice(max(int(at - radius), 0), max(int(at + radius) + 2, 0)) for at in (y, x))
        found[part] = np.hypot(self.columns[part] - x, self.rows[part] - y) < radius
        return found

    def sees(self, *joints: int, score: float = 0.5) -> bool:
        return bool(self.dog.scores[list(joints)].min() >= score)

    def color(self, area: np.ndarray | None = None) -> np.ndarray | None:
        """그 자리의 밝은 쪽 털 색. 털이 너무 적게 보이면 None"""
        found = self.pixels[self.fur if area is None else self.fur & area]
        if len(found) < MIN_PIXELS:
            return None
        luminance = _mean(found)
        low, high = np.percentile(luminance, LIT)
        lit = np.median(found[(luminance >= low) & (luminance <= high)], axis=0)
        if self.white is None:
            return lit
        # 색 있는 털은 밝은 쪽일수록 빛이 번져 옅게 찍힌다. 색감은 전체에서, 밝기만 밝은 쪽에서 읽는다
        hue = np.median(found / np.maximum(luminance, 1e-3)[:, None], axis=0)
        return hue * lit.mean() / hue.mean()

    def areas(self, view: str) -> dict[str, np.ndarray]:
        """이 사진에서 믿고 고를 수 있는 부위의 자리"""
        points, found = self.points, {}
        eyes = points[list(EYES)].mean(0)
        if self.sees(NOSE, *EYES, score=0.6) and self.face > 0.03 * self.size:
            found["head"] = self.near(eyes - (points[NOSE] - eyes) * 0.8, self.face * 0.8)
            found["muzzle"] = self.near(points[NOSE], self.face * 0.6) & (self.rows > eyes[1])
            if self.sees(*EARS):
                ears = [self.near(points[ear], self.face * 0.4) for ear in EARS]
                found["ears"] = ears[0] | ears[1]
        shoulders, hips = points[list(SHOULDERS)].mean(0), points[list(HIPS)].mean(0)
        if view == "front" and self.sees(*SHOULDERS):
            wide = abs(points[SHOULDERS[0], 0] - points[SHOULDERS[1], 0])
            found["chest"] = self.near(shoulders, wide * 0.4)
        if view in ("right", "left") and self.sees(*SHOULDERS, *HIPS):
            between = (self.columns > min(shoulders[0], hips[0])) & (
                self.columns < max(shoulders[0], hips[0])
            )
            trunk = np.where(self.mask & between, self.rows, 10**6).min(0)
            found["back"] = between & (self.rows < trunk + 0.08 * self.size)
        if view != "back" and self.sees(*PAWS):
            paws = [self.near(points[paw], 0.05 * self.size) for paw in PAWS]
            found["legs"] = paws[0] | paws[1]
        return found


def _agree(colors: list[np.ndarray], hue_only: bool = False) -> np.ndarray | None:
    """사진마다 읽은 색의 가운데 값. 서로 너무 다르면 None. hue_only면 밝기 차이는 조명 탓으로 보고 무시한다."""
    if hue_only:
        level = np.mean([c.mean() for c in colors])
        colors = [c * level / max(c.mean(), 1e-3) for c in colors]
    # 밝기를 맞춘 색은 카메라마다 조금씩 치우치므로 평균을 낸다
    middle = np.mean(colors, axis=0) if hue_only else np.median(colors, axis=0)
    return middle if max(_distance(c, middle) for c in colors) <= SPREAD else None


def _belly(dog: Dog, base: np.ndarray) -> tuple[np.ndarray | None, str | None]:
    """배 털의 색. 맨살이 비치는 곳은 뺀다."""
    if dog.scores[list(SHOULDERS + HIPS)].min() < 0.3:
        return None, "배 사진에서 배의 위치를 찾지 못함"
    fur = _Fur(dog)
    shoulders = fur.points[list(SHOULDERS)].mean(0)
    hips = fur.points[list(HIPS)].mean(0)
    middle, reach = (shoulders + hips) / 2, np.linalg.norm(shoulders - hips) * 0.4
    area = fur.near(middle, max(reach, 0.08 * fur.size))
    here = fur.fur & area
    if here.sum() < MIN_PIXELS:
        return None, "배 사진에서 배 털이 너무 적게 보임"
    others = fur.color(~area)
    if others is None:
        return None, "배 말고는 털이 보이지 않아 맨살과 털을 구분할 수 없음"
    skin = here & (_lab(fur.pixels)[..., 1] > _lab(others)[1] + SKIN_RED)
    share = skin.sum() / here.sum()
    if share > MAX_SKIN:
        return None, f"배에 분홍 맨살이 {share:.0%} 보여서 털 색을 정할 수 없음"
    color = fur.color(area & ~skin)
    if color is None:
        return None, "배 사진에서 배 털이 너무 적게 보임"
    return _fur_like(base * color / np.maximum(others, 1e-3)), None


def _white_share(furs: dict[str, _Fur]) -> float | None:
    """사진들의 평균. 정면은 가슴이, 뒤는 엉덩이가 크게 보이므로 옆 사진이 있으면 옆 사진만 쓴다."""
    shares = {view: fur.white_share for view, fur in furs.items() if fur.white_share is not None}
    sides = [share for view, share in shares.items() if view in ("right", "left")]
    return round(float(np.mean(sides or list(shares.values()))), 2) if shares else None


def read_colors(
    dogs: dict[str, Dog],
) -> tuple[dict[str, str | None], float | None, dict[str, str]]:
    """돌려주는 값: {부위: "#rrggbb"}, 흰 털의 비율, {못 읽은 부위: 이유}. 배 사진은 배 색에만 쓴다.

    흰 털의 비율은 두 색일 때만 있고, 아니면 None이다.
    """
    colors: dict[str, str | None] = dict.fromkeys(KEYS)
    furs = {view: _Fur(dogs[view]) for view in WHOLE_BODY_VIEWS if view in dogs}
    split = {view for view, fur in furs.items() if fur.split()}
    two_tone = len(split) * 2 >= len(furs) > 0
    if two_tone:  # 두 색으로 나뉘지 않은 사진은 흰 털이 섞여 있으므로 쓰지 않는다
        furs = {view: fur for view, fur in furs.items() if view in split}
    elif split:
        for view in split:
            furs[view].join()
    bodies = {view: color for view, fur in furs.items() if (color := fur.color()) is not None}
    if not bodies:
        return colors, None, dict.fromkeys(KEYS, "온몸 털이 보이는 사진(정면, 옆, 뒤)이 없음")
    base = _agree(list(bodies.values()), hue_only=two_tone)
    if base is not None:
        base = _in_hue(base, DEEP_HUE) if two_tone else base
        base = base * np.percentile([body.mean() for body in bodies.values()], 75) / base.mean()
    if base is None:
        return colors, None, dict.fromkeys(KEYS, "사진마다 털 색이 너무 다르게 나옴")
    colors["base"] = _hex(base)

    missing: dict[str, str] = {}
    if two_tone:
        whites = [fur.white / fur.white.max() for fur in furs.values() if fur.white is not None]
        white = _agree(whites, hue_only=True) if whites else None
        if white is None:
            missing["white"] = "흰 털의 색이 사진마다 다르게 나옴"
        elif _vivid(white) > CREAM:
            missing["white"] = "조명이 노래서 흰 털의 색을 알 수 없음"
        else:
            white = _in_hue(white, PALE_HUE)
            colors["white"] = _hex(white / white.max() * WHITE_LEVEL)
    else:
        missing["white"] = "색 있는 털과 흰 털이 뚜렷하게 나뉘지 않음"
    seen: dict[str, list[np.ndarray]] = {}
    for view, fur in furs.items():
        for part, area in fur.areas(view).items():
            color = fur.color(area)
            if color is not None and view in bodies:
                # 사진마다 밝기가 다르므로 같은 사진의 온몸 색과 견준 비율로 옮긴다
                moved = base * color / np.maximum(bodies[view], 1e-3)
                moved = _in_hue(moved, DEEP_HUE) if two_tone else _fur_like(moved)
                seen.setdefault(part, []).append(moved)
    if "belly" in dogs and two_tone:
        missing["belly"] = "흰 털이 섞인 강아지는 배 색을 따로 읽지 않음"
    elif "belly" in dogs:
        color, why = _belly(dogs["belly"], base)
        if color is not None:
            seen["belly"] = [color]
        elif why:
            missing["belly"] = why
    else:
        missing["belly"] = "배 사진이 없음"

    for part in PARTS[1:]:
        if part not in seen:
            missing.setdefault(part, "이 부위가 또렷하게 보이는 사진이 없음")
            continue
        color = _agree(seen[part])
        if color is None:
            missing[part] = "사진마다 색이 너무 다르게 나옴"
        elif two_tone and color.mean() > TOO_BRIGHT * base.mean():
            missing[part] = "빛을 받아 이 부위만 너무 밝게 찍힘"
        else:
            colors[part] = _hex(base if _distance(color, base) < SAME else color)
    missing["tail"] = "꼬리만 따로 고를 기준이 없음"
    return colors, _white_share(furs) if two_tone else None, missing
