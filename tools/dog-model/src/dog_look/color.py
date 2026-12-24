"""털 색. 강아지만 오려낸 뒤 그늘진 털은 빼고 밝은 쪽 털에서 읽는다.

조명은 세 가지로 덜어 낸다. 모두 추정이라 실제 털 색과 조금 다를 수 있다.
1. 배경의 밝은 무채색(벽, 바닥 등)을 흰색으로 본다. 틀릴 수 있어서 일부만 고친다.
2. 강아지 털에는 푸른색과 초록색이 없으므로, 그렇게 보이면 조명 탓으로 보고 없앤다.
3. 그늘은 털을 어둡게만 만들므로, 여러 장이면 밝게 나온 쪽의 밝기를 쓴다.
"""

import numpy as np
from scipy.ndimage import distance_transform_edt

from .models import EARS, EYES, HIPS, NOSE, PAWS, SHOULDERS, Dog

PARTS = ("base", "back", "belly", "chest", "legs", "head", "muzzle", "tail", "ears")
WHOLE_BODY_VIEWS = ("front", "right", "left", "back")

LIT = (50, 90)  # 밝기 순서로 이 구간(%)의 털만 쓴다. 아래는 그늘, 위는 번쩍이는 털이다
MAX_CAST = 1.12  # 조명 색 보정 한계. 넘으면 벽지 색 같은 것을 조명으로 착각했을 수 있다
MAX_GAIN = 1.25  # 밝기 보정 한계
SAME = 9.0  # 바탕색과 이보다 덜 다르면 같은 색으로 본다. 그늘 때문에 생기는 차이다
SPREAD = 14.0  # 사진끼리 이보다 더 다르면 색을 정하지 않는다
MIN_PIXELS = 150
SKIN_RED = 3.0  # 같은 사진의 다른 털보다 이만큼 붉으면 맨살이 비치는 것으로 본다
MAX_SKIN = 0.35  # 맨살이 이보다 많이 보이면 털 색으로 쓰지 않는다


def _linear(rgb: np.ndarray) -> np.ndarray:
    c = rgb / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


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
    """두 색의 차이. 밝기는 그늘 때문에도 달라지므로 절반만 친다."""
    return float(np.linalg.norm((_lab(a) - _lab(b)) * (0.5, 1, 1)))


def _light(dog: Dog, pixels: np.ndarray) -> np.ndarray:
    """조명 색과 밝기를 되돌리는 배율(RGB). 기준으로 삼을 밝은 배경이 없으면 1"""
    away = distance_transform_edt(~dog.mask) > 0.02 * max(dog.mask.shape)
    background = pixels[away]
    if len(background) < 0.05 * dog.mask.size:
        return np.ones(3)
    luminance = background.mean(1)
    grey = np.ptp(background, axis=1) < 0.25 * background.max(1)
    clipped = background.max(1) > 0.97
    usable = background[grey & ~clipped & (luminance > 0.35)]
    if len(usable) < 0.01 * dog.mask.size:
        return np.ones(3)
    bright = usable[usable.mean(1) >= np.percentile(usable.mean(1), 90)]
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


class _Fur:
    """사진 한 장의 털. 조명을 보정한 색과, 털이 아닌 곳을 뺀 자리를 갖고 있다."""

    def __init__(self, dog: Dog):
        raw = _linear(np.asarray(dog.image, float))
        self.dog = dog
        self.pixels = raw * _light(dog, raw)
        ys, xs = np.nonzero(dog.mask)
        self.size = float(np.hypot(np.ptp(ys), np.ptp(xs)))
        self.rows, self.columns = np.indices(dog.mask.shape)
        # 가장자리는 배경색이 섞이므로 안쪽만 쓴다
        self.fur = distance_transform_edt(dog.mask) > 0.012 * self.size
        self.face = float(np.linalg.norm(dog.points[1] - dog.points[2]))
        for joint in (NOSE, *EYES):
            if dog.scores[joint] > 0.3:
                self.fur &= ~self.near(dog.points[joint], max(0.02 * self.size, 0.22 * self.face))
        # 혀나 옷처럼 새빨간 곳
        red, green, blue = np.moveaxis(self.pixels, -1, 0)
        self.fur &= ~((red > 2.2 * green) & (red > 2.2 * blue) & (red > 0.15))
        whole = self.color()
        if whole is not None:
            self.pixels = self.pixels * (_fur_like(whole) / np.maximum(whole, 1e-3))

    def near(self, point: np.ndarray, radius: float) -> np.ndarray:
        return np.hypot(self.columns - point[0], self.rows - point[1]) < radius

    def sees(self, *joints: int, score: float = 0.5) -> bool:
        return bool(self.dog.scores[list(joints)].min() >= score)

    def color(self, area: np.ndarray | None = None) -> np.ndarray | None:
        """그 자리의 밝은 쪽 털 색. 털이 너무 적게 보이면 None"""
        found = self.pixels[self.fur if area is None else self.fur & area]
        if len(found) < MIN_PIXELS:
            return None
        luminance = found.mean(1)
        low, high = np.percentile(luminance, LIT)
        return np.median(found[(luminance >= low) & (luminance <= high)], axis=0)

    def areas(self, view: str) -> dict[str, np.ndarray]:
        """이 사진에서 믿고 고를 수 있는 부위의 자리"""
        points, found = self.dog.points, {}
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
            trunk = np.where(self.dog.mask & between, self.rows, 10**6).min(0)
            found["back"] = between & (self.rows < trunk + 0.08 * self.size)
        if view != "back" and self.sees(*PAWS):
            paws = [self.near(points[paw], 0.05 * self.size) for paw in PAWS]
            found["legs"] = paws[0] | paws[1]
        return found


def _agree(colors: list[np.ndarray]) -> np.ndarray | None:
    """사진마다 읽은 색의 가운데 값. 서로 너무 다르면 None"""
    middle = np.median(colors, axis=0)
    return middle if max(_distance(c, middle) for c in colors) <= SPREAD else None


def _belly(dog: Dog, base: np.ndarray) -> tuple[np.ndarray | None, str | None]:
    """배 털의 색. 맨살이 비치는 곳은 뺀다."""
    if dog.scores[list(SHOULDERS + HIPS)].min() < 0.3:
        return None, "배 사진에서 배의 위치를 찾지 못함"
    fur = _Fur(dog)
    shoulders = dog.points[list(SHOULDERS)].mean(0)
    hips = dog.points[list(HIPS)].mean(0)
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


def read_colors(dogs: dict[str, Dog]) -> tuple[dict[str, str | None], dict[str, str]]:
    """돌려주는 값: {부위: "#rrggbb"}, {못 읽은 부위: 이유}. 배 사진은 배 색에만 쓴다."""
    colors: dict[str, str | None] = dict.fromkeys(PARTS)
    furs = {view: _Fur(dogs[view]) for view in WHOLE_BODY_VIEWS if view in dogs}
    bodies = {view: color for view, fur in furs.items() if (color := fur.color()) is not None}
    if not bodies:
        return colors, dict.fromkeys(PARTS, "온몸 털이 보이는 사진(정면, 옆, 뒤)이 없음")
    base = _agree(list(bodies.values()))
    if base is not None:
        base = base * np.percentile([body.mean() for body in bodies.values()], 75) / base.mean()
    if base is None:
        return colors, dict.fromkeys(PARTS, "사진마다 털 색이 너무 다르게 나옴")
    colors["base"] = _hex(base)

    missing: dict[str, str] = {}
    seen: dict[str, list[np.ndarray]] = {}
    for view, fur in furs.items():
        for part, area in fur.areas(view).items():
            color = fur.color(area)
            if color is not None and view in bodies:
                # 사진마다 밝기가 다르므로 같은 사진의 온몸 색과 견준 비율로 옮긴다
                moved = base * color / np.maximum(bodies[view], 1e-3)
                seen.setdefault(part, []).append(_fur_like(moved))
    if "belly" in dogs:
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
        else:
            colors[part] = _hex(base if _distance(color, base) < SAME else color)
    missing["tail"] = "꼬리만 따로 고를 기준이 없음"
    return colors, missing
