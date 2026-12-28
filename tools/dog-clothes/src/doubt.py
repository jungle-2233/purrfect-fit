"""찾은 몸판이 옷처럼 생겼는지 본다. 정답이 없어도 알 수 있는 것만 본다.

펼친 옷의 몸판은 좌우가 비슷하고, 사진 속 옷 안에 있고, 등과 배의 폭과 길이가 크게 다르지 않다.
밑단을 옷 중간에 잡으면 남은 모양은 반듯해서, 밑단의 높이는 따로 본다.
여기에 어긋나면 AI가 자리를 잘못 읽은 것이라, 이상한 3D 옷을 만들지 않고 멈춘다. 백엔드는 한 번 더 읽어 본다.
조금 틀린 것은 알아채지 못한다. 기준은 정답이 있는 옷들의 진짜 답이 거의 걸리지 않게 잡았다.
"""

import cv2
import numpy as np

EVEN = 0.6  # 뒤집어 겹쳤을 때 이만큼은 겹쳐야 한다
OUTSIDE = 0.08  # 옷 밖으로 나간 넓이
CROSSED = 0.04  # 선이 스스로 꼬이면 둘러싼 넓이와 칠한 넓이가 이만큼 달라진다
SLIM, STOUT = 0.5, 1.8  # 폭 / 목에서 밑단까지의 길이
WIDTHS = 0.68, 1.35  # 배의 폭 / 등의 폭
LENGTHS = 0.45, 1.4  # 배의 길이 / 등의 길이
# 아래 두 기준은 치마 옷 4벌만 보고 정했다. 다른 옷에서는 맞지 않을 수 있다
LIFTED = 0.3  # 치마 옷의 등 밑단을 AI가 짚은 곳보다 옷 높이의 이만큼 넘게 올렸으면 치마가 아닌 것을 치마로 읽었다
SKIRT_BELLY = 0.75  # 치마 옷은 등판도 허리에서 끝나서, 배의 길이가 등의 이만큼은 된다


class Misread(ValueError):
    """AI가 짚은 자리로는 옷처럼 생긴 몸판이 나오지 않는다."""


def check_faces(spots, made, told):
    """spots = 사진마다 places.py의 Spots, made = 사진마다 찾은 선(0~1000), told = 부품 정보. 이상하면 Misread를 낸다."""
    sizes = {side: _check(spots[side].picture, made[side], side) for side in made if side != "side"}
    has_skirt = told["skirt"] != "none"
    if has_skirt and "back" in sizes:
        said, found = (_level(spots["back"].picture, y) for y in (spots["back"].hem_said, _hem(made["back"])))
        if said - found > LIFTED:
            raise Misread("back hem lifted")
    if sizes.keys() >= {"back", "belly"}:
        (wide, long), (belly_wide, belly_long) = sizes["back"], sizes["belly"]
        if not WIDTHS[0] < belly_wide / wide < WIDTHS[1]:
            raise Misread("widths")
        if not LENGTHS[0] < belly_long / long < LENGTHS[1]:
            raise Misread("lengths")
        if has_skirt and belly_long / long < SKIRT_BELLY:
            raise Misread("skirt belly")
        back_hem, belly_hem = (_level(spots[side].picture, _hem(made[side])) for side in ("back", "belly"))
        if not has_skirt and back_hem < belly_hem:  # 배판은 등판보다 짧다. 바지의 허리를 밑단으로 짚었다
            raise Misread("back hem above belly")


def _hem(lines):
    """밑단 가운데의 높이(0~1)"""
    return lines["hem"][len(lines["hem"]) // 2][1] / 1000


def _level(picture, y):
    """사진 속 높이(0~1)가 옷의 위에서 얼마나 내려왔는지(옷 높이의 비율)"""
    rows = np.where((picture.deep > 0).any(1))[0]
    return (y * picture.deep.shape[0] - rows[0]) / max(1, np.ptp(rows))


def _check(picture, lines, side):
    """몸판의 폭과 길이를 옷 전체 높이의 비율로 돌려준다."""
    cloth = np.uint8(picture.deep > 0)
    size = np.array(cloth.shape[::-1]) / 1000
    neck, right, hem, left = (
        np.array(lines[name], float) * size for name in ("neck", "right", "hem", "left")
    )
    loop = np.vstack([neck, right, hem[::-1], left[::-1]])
    top, low = (neck[0] + neck[-1]) / 2, (hem[0] + hem[-1]) / 2
    long = float(np.hypot(*(low - top)))
    if long < 1:
        raise Misread(f"{side} flat")
    body = cv2.fillPoly(np.zeros_like(cloth), [np.int32(loop.round())], 1)
    area = max(1, int(body.sum()))
    if (body & (1 - cloth)).sum() / area > OUTSIDE:
        raise Misread(f"{side} outside")
    if abs(area / max(1.0, cv2.contourArea(np.float32(loop))) - 1) > CROSSED + 2 / long:
        raise Misread(f"{side} crossed")
    down = (low - top) / long
    turned = np.stack([(loop - top) @ [down[1], -down[0]], (loop - top) @ down], 1) * 200 / long
    rows = _fill(turned)
    wide = int(np.ptp(np.where(rows.any(0))[0])) if rows.any() else 0
    middle = turned[:, 0].min() + turned[:, 0].max()
    flipped = _fill(turned * [-1, 1] + [middle, 0])
    if (rows & flipped).sum() / max(1, (rows | flipped).sum()) < EVEN:
        raise Misread(f"{side} uneven")
    if not SLIM < wide / 200 < STOUT:
        raise Misread(f"{side} shape")
    tall = float(np.ptp(np.where(cloth.any(1))[0])) or 1.0
    return wide / 200 * long / tall, long / tall


def _fill(loop):
    return cv2.fillPoly(np.zeros((400, 1000), np.uint8), [np.int32((loop + [500, 80]).round())], 1)
