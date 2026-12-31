"""사진에서 목줄을 뺀 강아지만 오려 내고, 작은 칸마다의 특징(DINOv2)을 본다. 3D가 없어도 되는 일이라 얼굴과 몸을 만드는 동안 옆에서 해 둔다(later)."""

from dataclasses import dataclass
from pathlib import Path

import numpy as np
from dog_look.models import Dog
from PIL import Image

from . import fast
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
