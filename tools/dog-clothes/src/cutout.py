"""사진에서 옷이 있는 자리를 찾는다. 흰 바탕에 놓인 흰 옷도 찾는다."""

import cv2
import numpy as np

from photo import cut_out, disk, fill_holes, to_lab

SIZE = 640  # 이 크기로 줄여서 잰다(긴 쪽 px)
PALE = 2.2  # 배경과 색이 이만큼만 달라도 옷일 수 있다(Lab). 흰 바탕의 크림색 옷은 10쯤 다르다
SHADE = 26  # 배경보다 이만큼까지 어둡고 색과 결이 없으면 바닥의 그림자
GRAINY = (
    1.2  # 배경에 모래알 같은 잡티가 이보다 세면(Lab) 먼저 고르게 한다. 그대로 두면 배경도 옷감의 결로 보인다
)
BRUSH = 21  # 배경이 번질 수 있는 가장 좁은 길의 폭
RAMP = 7  # 그림자는 한 점(px)마다 이보다 천천히 어두워진다
FLAT = 12  # 배경보다 이만큼까지 어두우면서 색이 고른 넓은 자리는 그림자가 아니라 흰 옷감인지 따로 본다
HALO = 17  # 옷 둘레에 붙은 배경과 그림자로 볼 띠의 폭
MISSED = 0.93  # cut_out이 옅은 옷감을 이보다 많이 놓쳤으면 pale_garment를 쓴다


def cut(photo):
    """옷이면 1, 배경이면 0. 색이 뚜렷한 옷은 cut_out이 더 정확하고, 배경과 비슷한 옷은 cut_out이 많이 놓친다."""
    if _grain(photo) > GRAINY:
        photo = cv2.bilateralFilter(photo, 9, 45, 4)
    sharp, pale = cut_out(photo), pale_garment(photo)
    sharp &= cv2.dilate(
        pale, np.ones((3, 3), np.uint8)
    )  # 작은 사진에서는 cut_out이 옷 둘레의 배경을 덩어리로 붙인다
    return _without_halo(photo, sharp if (sharp & pale).sum() > MISSED * pale.sum() else pale)


def _without_halo(photo, mask):
    """색이 뚜렷한 옷의 둘레에 얇게 붙은 배경과 그림자를 떼어 낸다. 흰 옷의 가장자리는 건드리지 않는다."""
    small, lab = _small(photo)
    mask = cv2.resize(mask, small.shape[1::-1], interpolation=cv2.INTER_NEAREST)
    gap = lab - _ground(lab)[0]
    weak = (gap[..., 0] > -40) & (gap[..., 0] < 4) & (np.hypot(gap[..., 1], gap[..., 2]) < 5)
    white = white_cloth(gap)
    weak &= ~white
    strong = cv2.morphologyEx(mask & ~weak, cv2.MORPH_OPEN, disk(5))
    outside = 1 - mask
    halo = (
        mask & weak & cv2.dilate(strong, disk(2 * HALO + 1)) & cv2.dilate(outside, disk(2 * HALO + 3))
    ) | outside
    _, spots = cv2.connectedComponents(halo.astype(np.uint8), connectivity=4)
    reached = np.isin(spots, np.unique(spots[outside > 0])) & (halo > 0)
    clean = (
        cv2.morphologyEx(mask & ~reached, cv2.MORPH_CLOSE, disk(21)) & mask
    )  # 옷 가장자리의 흰 줄무늬는 되살린다
    clean = cv2.medianBlur(clean & ((1 - _shadow_ramp(gap, 1 - clean)) | white), 9)
    return cv2.resize(clean, photo.shape[1::-1], interpolation=cv2.INTER_NEAREST)


def _shadow_ramp(gap, outside):
    """배경에서 옷 쪽으로 색 없이 서서히 어두워지는 띠. 옷에 닿으면 색이나 밝기가 갑자기 바뀌므로 거기서 멈춘다."""
    light, plain = gap[..., 0], np.hypot(gap[..., 1], gap[..., 2]) < 5
    ramp, cross = np.zeros_like(outside), np.ones((3, 3), np.uint8)
    for _ in range(2 * HALO):
        beside = cv2.dilate(np.where(outside | ramp, light, -999).astype("f4"), cross)  # 바로 바깥의 밝기
        more = plain & (light < beside - 0.3) & (light > beside - RAMP) & ((outside | ramp) == 0)
        if not more.any():
            break
        ramp[more] = 1
    return ramp


def pale_garment(photo):
    """사진 테두리에서 이어지는 배경 색을 아주 좁게 잡아, 배경과 거의 같은 색의 옷도 남긴다."""
    small, lab = _small(photo)
    ground, rim = _ground(lab)
    gap = lab - ground
    far = np.abs(gap).max(2)
    pale = max(PALE, 2 * np.percentile(np.abs(rim - ground).max(1), 60))
    calm = to_lab(cv2.GaussianBlur(small, (0, 0), 1.6))
    slope = (
        np.sqrt(
            sum(
                cv2.Sobel(calm[..., k], cv2.CV_32F, *way, ksize=3) ** 2
                for k in range(3)
                for way in ((1, 0), (0, 1))
            )
        )
        / 8
    )
    shadow = (
        (gap[..., 0] < 0) & (gap[..., 0] > -SHADE) & (np.hypot(gap[..., 1], gap[..., 2]) < 5) & (slope < 0.9)
    )

    shadow &= ~white_cloth(gap)
    sure = _not_ground((far < max(3.2 * pale, 7)) | shadow)
    weak = _not_ground((far < pale) | shadow)
    weak = fill_holes(
        cv2.morphologyEx(cv2.morphologyEx(weak, cv2.MORPH_OPEN, disk(5)), cv2.MORPH_CLOSE, disk(9))
    )
    weak = cv2.morphologyEx(
        weak & (1 - sure), cv2.MORPH_OPEN, disk(13)
    )  # 옷 둘레의 옅은 번짐은 얇아서 빠진다
    mask = cv2.morphologyEx(cv2.morphologyEx(sure | weak, cv2.MORPH_CLOSE, disk(9)), cv2.MORPH_OPEN, disk(7))

    count, spots, stats, _ = cv2.connectedComponentsWithStats(mask)
    if count > 1:
        areas = stats[1:, 4]
        mask = fill_holes(np.isin(spots, 1 + np.flatnonzero(areas > 0.06 * areas.max())).astype(np.uint8))
    return cv2.resize(mask, photo.shape[1::-1], interpolation=cv2.INTER_LINEAR)


def has_white_cloth(photo):
    """새하얀 배경에 흰 옷이 놓인 사진인지"""
    lab = _small(photo)[1]
    return bool(white_cloth(lab - _ground(lab)[0]).any())


def white_cloth(gap):
    """새하얀 배경에 놓인 흰 옷감. 그림자는 옷에서 멀어질수록 서서히 옅어지지만, 옷감은 가장자리에서 바로 어두워진 뒤 고르다.

    gap = 배경과의 색 차이(Lab)
    """
    light = gap[..., 0]
    pale = np.uint8((light < -PALE) & (light > -FLAT) & (np.hypot(gap[..., 1], gap[..., 2]) < 5))
    ground = np.uint8(np.abs(gap).max(2) < 1.2)
    pale = cv2.morphologyEx(pale, cv2.MORPH_OPEN, disk(5))
    found = np.zeros(pale.shape, bool)
    count, spots, stats, _ = cv2.connectedComponentsWithStats(pale)
    near = cv2.distanceTransform(1 - ground, cv2.DIST_L2, 5)  # 배경까지의 거리
    for number in range(1, count):
        if stats[number, 4] < 0.04 * pale.size:
            continue
        spot = spots == number
        rim, core = light[spot & (near > 3) & (near < 8)], light[spot & (near > 20)]
        if min(len(rim), len(core)) < 200:
            continue
        low, usual, high = np.percentile(core, (10, 50, 90))
        if high - low < 5 and np.median(rim) < 0.75 * usual:
            found |= spot
    return found


def _grain(photo):
    """사진 테두리에서 이웃한 점끼리 색이 다른 정도"""
    lab = to_lab(photo)
    rough = np.abs(lab - cv2.GaussianBlur(lab, (0, 0), 2))[2:-2, 2:-2]
    rim = [part.reshape(-1, 3) for part in (rough[:6], rough[-6:], rough[:, :6], rough[:, -6:])]
    return np.median(np.concatenate(rim), 0).max()


def _ground(lab):
    """배경의 색과, 그것을 잰 사진 테두리의 점들"""
    rim = np.concatenate([part.reshape(-1, 3) for part in (lab[:7], lab[-7:], lab[:, :7], lab[:, -7:])])
    return np.median(rim, 0), rim


def _small(photo):
    scale = SIZE / max(photo.shape[:2])
    way = cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC
    small = cv2.resize(photo, None, fx=scale, fy=scale, interpolation=way)
    return small, to_lab(cv2.GaussianBlur(small, (0, 0), 0.8))


def _not_ground(ground):
    """배경 색이 사진 테두리에서 이어지지 않는 자리. 배경은 굵은 붓으로만 번진다. 흰 옷의 윤곽이 군데군데 끊겨도 안으로 새지 않는다."""
    ground = cv2.morphologyEx(ground.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    framed = cv2.copyMakeBorder(ground, BRUSH, BRUSH, BRUSH, BRUSH, cv2.BORDER_CONSTANT, value=1)
    _, spots = cv2.connectedComponents(cv2.erode(framed, disk(BRUSH)), connectivity=4)
    reached = np.uint8(spots == spots[0, 0])
    reached = cv2.dilate(reached, disk(BRUSH + 4)) & framed
    return 1 - reached[BRUSH:-BRUSH, BRUSH:-BRUSH]
