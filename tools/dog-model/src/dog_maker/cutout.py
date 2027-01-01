"""사진에서 목줄을 뺀 강아지만 오려 내고, 작은 칸마다의 특징(DINOv2)을 본다. 3D가 없어도 되는 일이라 얼굴과 몸을 만드는 동안 옆에서 해 둔다(later)."""

from dataclasses import dataclass
from pathlib import Path

import numpy as np
from dog_look.models import Dog
from PIL import Image

from . import fast, like_photo
from . import ndimage as nd
from .dino import CELL, features
from .known_dogs import short

SIDE = 630  # 얼굴이 보이는 사진을 보는 크기
TURNED_SIDE = 448  # 네 방향으로 돌려 보는 사진의 크기
COLLAR = dict(np.load(Path(__file__).parent / "data" / "collar.npz"))


@dataclass
class Cutout:
    """사진 한 장의 강아지"""

    image: Image.Image
    mask: np.ndarray  # 강아지인 자리. 목줄과 하네스는 뺀다. 털 색으로 칠하지 않게
    box: dict[int, tuple[int, int, int, int]]  # 돌린 횟수(90도씩) → 특징을 본 네모
    seen: dict[int, np.ndarray]  # 돌린 횟수 → 칸마다의 특징(known_dogs와 견주는 짧은 것)
    parts: np.ndarray | None = None  # 바로 선 사진의 칸마다의 부위(head_shape). 처음 물을 때 채운다


def box_of(mask):
    """강아지가 다 들어가는 정사각형 (왼쪽, 위, 오른쪽, 아래). 사진 밖으로 나갈 수 있다"""
    y, x = np.nonzero(mask)
    s = max(y.max() - y.min(), x.max() - x.min()) * 1.08
    cx, cy = (x.max() + x.min()) / 2, (y.max() + y.min()) / 2
    return int(cx - s / 2), int(cy - s / 2), int(cx + s / 2), int(cy + s / 2)


def crop_mask(mask, side, box):
    """강아지인 자리를 네모만큼 잘라 한 변을 side로 맞춘다"""
    inside = Image.new("L", (box[2] - box[0],) * 2)
    inside.paste(Image.fromarray((mask * 255).astype(np.uint8)), (-box[0], -box[1]))
    return np.asarray(inside.resize((side, side))) > 128


def crop(image, mask, side, box=None):
    """배경을 회색으로 지우고 네모만큼 잘라 한 변을 side로 맞춘다 → (그림, 강아지인 자리, 네모)"""
    box = box or box_of(mask)
    pixels = fast.paint_out(np.array(image), mask, 205)
    cut = Image.new("RGB", (box[2] - box[0],) * 2, (200, 200, 200))
    cut.paste(Image.fromarray(pixels), (-box[0], -box[1]))
    return cut.resize((side, side), Image.LANCZOS), crop_mask(mask, side, box), box


def _find_collar(mask, seen, inside, box):
    """목줄과 하네스 자리. 자리를 표시해 둔 사진들로 맞춘 식(data/collar.npz)으로 찾는다"""
    likely = nd.zoom(seen @ COLLAR["w"] + COLLAR["b"], CELL, order=1)
    likely = nd.binary_dilation((likely > 0) & inside, iterations=7)
    width = box[2] - box[0]
    likely = Image.fromarray((likely * 255).astype(np.uint8)).resize((width, width))
    whole = Image.new("L", mask.shape[::-1])
    whole.paste(likely, (box[0], box[1]))
    return (np.asarray(whole) > 127) & mask


def _find_things(dog: Dog, image, mask):
    """옷, 리본, 신발처럼 털에 없는 색인 자리. 강아지 털은 주황에서 노랑 사이의 색이고, 붉은 털도 새빨갛지는 않다.
    검은 털에 비친 하늘빛과 혀, 분홍 귓속은 물건보다 옅어서 남는다"""
    step = 4  # 색만 보면 되니 넷에 한 칸만 본다
    at = np.argwhere(mask[::step, ::step])
    small = np.asarray(image.convert("RGB"))[::step, ::step]
    color = like_photo.lab((small[at[:, 0], at[:, 1]] / 255.0) ** 2.2)
    strong = np.hypot(color[:, 1], color[:, 2])
    hue = np.degrees(np.arctan2(color[:, 2], color[:, 1]))  # 0 분홍, 40 빨강, 60 주황, 90 노랑
    red, other = np.full(len(at), 50.0), np.zeros(len(at))
    face = dog.points[:5, :2] * image.width / dog.image.width  # 코, 두 눈, 두 귀
    if dog.scores[:3].min() > 0.5:
        size = np.hypot(*(face[0] - face[1:3].mean(0)))
        away = np.linalg.norm(at[:, None, ::-1] * step - face, axis=2) / max(size, 1)
        # 혀와 햇빛이 비친 귓속은 더 짙어야 물건으로 본다. 플래시에 빛난 눈은 물건이 아니다
        red[(away[:, 0] < 1.7) | (away[:, 3:].min(1) < 1.3)] = 65.0
        other[away[:, 1:3].min(1) < 0.5] = 999.0
    sure = (
        ((hue > -45) & (hue < 38) & (strong > red))
        | ((hue >= 38) & (hue < 52) & (strong > 78))
        | (((hue > 115) | (hue < -150)) & (strong > 30))
        | ((hue >= -150) & (hue <= -45) & (strong > 48))
    ) & (strong > other)
    # 물건의 그늘진 쪽과 입 바로 밑은 덜 짙어도, 짙은 쪽과 이어져 있으면 같이 뺀다
    maybe = sure | ((hue > -45) & (hue < 48) & (strong > 55) & (strong > other))
    thing, seed = np.zeros(small.shape[:2], bool), np.zeros(small.shape[:2], bool)
    thing[at[:, 0], at[:, 1]], seed[at[:, 0], at[:, 1]] = maybe, sure
    groups, n = nd.label(nd.binary_closing(thing, iterations=2))
    count = np.bincount(groups[seed], minlength=n + 1)
    # 짙은 자리가 띄엄띄엄 있으면 햇빛에 붉게 찍힌 털이다
    big = (count > 0.002 * len(at)) & (count > 0.25 * np.bincount(groups.ravel()))
    big[0] = False
    thing = nd.binary_dilation(big[groups], iterations=2)
    return mask & np.kron(thing, np.ones((step, step), bool))[: mask.shape[0], : mask.shape[1]]


def cut_out(dog: Dog, turn: bool) -> Cutout:
    """turn: 어느 쪽이 위인지 몰라 네 방향으로 돌려 봐야 하는지"""
    image = dog.image
    mask = np.asarray(Image.fromarray(dog.mask).resize(image.size, Image.NEAREST)) > 0
    mask = nd.binary_fill_holes(nd.binary_opening(mask, iterations=2))
    cut, inside, box = crop(image, mask, SIDE)
    seen = features(cut, inside)
    collar = _find_collar(mask, seen, inside, box)
    if collar.sum() > 40:
        mask = mask & ~collar
    things = _find_things(dog, image, mask)
    if things.sum() < 0.6 * mask.sum():
        mask = mask & ~things
    cutout = Cutout(image, mask, {0: box}, {0: short(seen)})
    if turn:
        _look_turned(cutout)
    return cutout


def _look_turned(cutout: Cutout) -> None:
    """눈과 코를 못 찾은 사진(누운 배 사진 등)은 어느 쪽이 위인지 몰라 네 방향으로 돌려 본다"""
    for turn in range(4):
        cut, inside, cutout.box[turn] = crop(
            Image.fromarray(np.rot90(cutout.image, turn)),
            np.rot90(cutout.mask, turn),
            TURNED_SIDE,
        )
        cutout.seen[turn] = short(features(cut, inside))
