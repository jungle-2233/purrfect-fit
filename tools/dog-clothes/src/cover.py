"""옷판을 덮은 소매나 구멍을 걷어 내고, 가려진 자리를 같은 옷의 천으로 채운다."""

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt

from cutout import cut, has_white_cloth
from photo import to_lab

LIKE, PALE_LIKE = 9, 2.5  # 배경과 색이 이만큼 안에 있으면 배경으로 본다. 흰 배경의 흰 옷은 5쯤 달라서 더 좁게 본다
PLAIN = 14.5  # 잔무늬가 이보다 약하면 무늬 없는 옷감으로 본다


def lines_of(face, photo):
    """짚은 자리(0~1)를 사진의 점으로"""
    size = np.array(photo.shape[1::-1], float)
    return {
        k: np.array(face[k], float) * size for k in ("neck", "neckSeam", "left", "right", "hem") if k in face
    }


def paper(photo, told):
    """짚은 옷판의 가장자리에 걸려 들어온 사진의 배경. 둘레 색과 같고 바로 안쪽의 옷감과는 다른 자리"""
    lab, wide = to_lab(photo).astype("f4"), photo.shape[1]
    rim = max(3, wide // 100)
    ground = np.median(
        np.concatenate(
            [
                lab[:rim].reshape(-1, 3),
                lab[-rim:].reshape(-1, 3),
                lab[:, :rim].reshape(-1, 3),
                lab[:, -rim:].reshape(-1, 3),
            ]
        ),
        0,
    )
    deep = cv2.erode(told.astype(np.uint8), np.ones((2 * round(wide * 0.03) + 1,) * 2, np.uint8)) > 0
    if not deep.any():
        return np.zeros(told.shape, bool)
    soft = lambda v: cv2.GaussianBlur(v, (0, 0), wide * 0.02)
    inside_color = (
        soft(lab * deep[..., None].astype("f4")) / np.maximum(soft(deep.astype("f4")), 1e-3)[..., None]
    )
    near = np.linalg.norm(cv2.GaussianBlur(lab, (0, 0), 1) - ground, axis=2) < 9
    other = (np.linalg.norm(inside_color - ground, axis=2) > 13) & (soft(deep.astype("f4")) > 0.02)
    spot = (told & ~deep & near & other).astype(np.uint8)
    return cv2.dilate(spot, np.ones((5, 5), np.uint8)) > 0


def cloth_only(photo, face, cuts=(), spare=None):
    """다른 천이 덮은 자리(holes)를 같은 줄의 옷감으로 메우고, 옷 바깥은 가장 가까운 옷감으로 덮는다.

    돌려주는 값: 옷판 사진, 따로 뗄 조각(소매, 모자)의 사진
    """
    line = lines_of(face, photo)
    size = np.array(photo.shape[1::-1])
    grow = max(1, round(size[0] * 0.008))
    area = lambda shapes: paint(shapes, photo.shape[:2])
    square = lambda n: np.ones((2 * n + 1,) * 2, np.uint8)
    shapes = [np.vstack([line["neck"], line["right"], line["hem"][::-1], line["left"][::-1]])]
    if "neckSeam" in line:
        shapes.append(np.vstack([line["neck"], line["neckSeam"][::-1]]))
    told = area(shapes) > 0
    seen = cv2.erode(cut(photo).astype(np.uint8), square(grow)) > 0
    inner = cv2.erode(told.astype(np.uint8), square(grow)) > 0
    sure = (inner & seen).sum() > 0.93 * inner.sum()  # 배경과 옷이 잘 갈렸다
    hidden, marks = [
        cv2.dilate(area([np.array(s) * size for s in face.get(name) or []]), square(grow)) > 0
        for name in ("holes", "marks")
    ]
    seen &= ~paper(photo, told)
    pieces = np.zeros(photo.shape[:2], bool)
    for piece in cuts:
        pieces |= area([np.array(piece["quad"]) * size]) > 0
    empty = see_through(photo) if face.get("bare") else np.zeros(photo.shape[:2], bool)
    panel = fold_over(
        photo, hidden & told, inner & (seen | ~sure) & ~hidden & ~marks & ~empty, face.get("plain"), spare
    )
    out = []
    for picture, mask in (
        (
            panel,
            ((seen & told) | (hidden & told) if sure or face.get("bare") else inner & ~paper(photo, told))
            & ~empty,
        ),
        (
            photo,
            seen & ~empty
            if sure or face.get("bare")
            else cv2.erode(pieces.astype(np.uint8), square(grow)) > 0,
        ),
    ):
        near = (
            distance_transform_edt(~mask, return_distances=False, return_indices=True)
            if mask.any()
            else np.indices(mask.shape)
        )
        out.append(picture[tuple(near)])
    return out


def paint(shapes, size):
    """여러 테두리의 안쪽을 1로 칠한다. 한꺼번에 칠하면 겹친 자리가 비므로 하나씩 칠한다."""
    spot = np.zeros(size, np.uint8)
    for shape in shapes:
        cv2.fillPoly(spot, [np.int32(shape)], 1)
    return spot


def see_through(photo):
    """어깨끈 사이처럼 옷에 둘러싸였어도 배경이 보이는 자리"""
    lab = cv2.GaussianBlur(to_lab(photo).astype("f4"), (0, 0), 0.8)
    rim = np.concatenate([lab[:6].reshape(-1, 3), lab[:, :6].reshape(-1, 3), lab[:, -6:].reshape(-1, 3)])
    near = PALE_LIKE if has_white_cloth(photo) else LIKE
    like = np.uint8(np.linalg.norm((lab - np.median(rim, 0)) * (0.7, 1.5, 1.5), axis=2) < near)
    return (cv2.morphologyEx(like, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0) | (cut(photo) == 0)


def cloth_like(photo, bare):
    """옷감의 넓은 그늘(색의 흐름)과, 그늘을 뺀 잔무늬의 세기. 잔무늬가 약하면 무늬 없는 옷감이다"""
    wide = photo.shape[1]
    lab, on = to_lab(photo).astype("f4"), bare.astype("f4")
    soft = lambda v, s: cv2.GaussianBlur(v, (0, 0), s)
    fine = soft(lab * on[..., None], wide * 0.006) / np.maximum(soft(on, wide * 0.006), 1e-3)[..., None]
    broad = soft(lab * on[..., None], wide * 0.05) / np.maximum(soft(on, wide * 0.05), 1e-3)[..., None]
    deep = cv2.erode(bare.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    return (
        float(np.percentile(np.linalg.norm((fine - broad)[deep] * (0.6, 1.5, 1.5), axis=1), 85))
        if deep.sum() > 200
        else 99.0
    )


def clean_square(bare, rough, most=1e9, share=0.62):
    """옷감만 보이는 네모 가운데 넓으면서 단추나 박음질이 가장 적은 곳의 (위, 왼쪽, 한 변).

    rough = 자리마다 잔무늬의 세기, most = 한 변의 한계, share = 들어갈 수 있는 가장 넓은 네모의 몇 배로 고를지
    """
    small = max(1, max(bare.shape) // 240)
    rows, cols = bare.shape[0] // small, bare.shape[1] // small
    cells = lambda v: v[: rows * small, : cols * small].reshape(rows, small, cols, small)
    on, energy = cells(bare).all((1, 3)), cells(rough**2).mean((1, 3))
    side = np.zeros(on.shape, int)
    side[0], side[:, 0] = on[0], on[:, 0]
    for y in range(1, rows):
        for x in range(1, cols):
            if on[y, x]:
                side[y, x] = 1 + min(side[y - 1, x], side[y, x - 1], side[y - 1, x - 1])
    n = max(1, min(round(side.max() * share), int(most / small)))
    total = np.pad(energy.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    ys, xs = np.where(side >= n)
    sums = (
        total[ys + 1, xs + 1]
        - total[ys + 1 - n, xs + 1]
        - total[ys + 1, xs + 1 - n]
        + total[ys + 1 - n, xs + 1 - n]
    )
    k = sums.argmin()
    return (ys[k] - n + 1) * small, (xs[k] - n + 1) * small, n * small


def usual_color(photo, face):
    """옷판에서 다른 천에 가리지 않은 옷감의 색(Lab)"""
    line, size = lines_of(face, photo), np.array(photo.shape[1::-1])
    spot = np.zeros(photo.shape[:2], np.uint8)
    cv2.fillPoly(
        spot, [np.int32(np.vstack([line["neck"], line["right"], line["hem"][::-1], line["left"][::-1]]))], 1
    )
    for name in ("holes", "marks"):
        for shape in face.get(name) or []:
            cv2.fillPoly(spot, [np.int32(np.array(shape) * size)], 0)
    return np.median(to_lab(photo)[spot > 0], 0) if spot.any() else None


def spare_cloth(photo, face, color=None):
    """등판에서 가장 넓고 깨끗한 옷감 한 조각(결만, 0이 평균). 소매에 많이 가려진 배판을 채울 때 쓴다.

    color = 배판 옷감의 색. 위아래 천의 색이 다른 옷에서 두 색에 걸친 조각을 고르지 않는다.
    """
    line, size, wide = lines_of(face, photo), np.array(photo.shape[1::-1]), photo.shape[1]
    inner = paint(
        [np.vstack([line["neck"], line["right"], line["hem"][::-1], line["left"][::-1]])], photo.shape[:2]
    )
    covers = [np.array(s) * size for name in ("holes", "marks") for s in face.get(name) or []]
    bare = (cv2.erode(inner, np.ones((5, 5), np.uint8)) > 0) & (
        cv2.dilate(paint(covers, photo.shape[:2]), np.ones((7, 7), np.uint8)) == 0
    )
    if color is not None:
        far = np.linalg.norm(
            (to_lab(cv2.GaussianBlur(photo, (0, 0), wide * 0.012)) - color) * (0.4, 1, 1), axis=2
        )
        if (same := bare & (far < 24)).sum() > 0.1 * bare.sum():
            bare = same
    if not bare.any():
        return None
    on, picture = bare.astype("f4"), photo.astype("f4")
    soft = lambda v: cv2.GaussianBlur(v, (0, 0), wide * 0.03)
    fine = picture - soft(picture * on[..., None]) / np.maximum(soft(on), 1e-4)[..., None]
    top, left, side = clean_square(bare, np.linalg.norm(fine, axis=2), 0.24 * wide)
    tile = fine[top : top + side, left : left + side]
    return tile - tile.mean((0, 1)) if side > 0.1 * wide else None


def specks(photo, bare):
    """옷감 위의 작은 점무늬나 자수. 가려진 자리의 둘레에 하나 걸리면 그 색이 길게 번진다."""
    wide, on = photo.shape[1], bare.astype("f4")
    soft = lambda v, s: cv2.GaussianBlur(v, (0, 0), s)
    lab = to_lab(photo)
    mean = lambda s: soft(lab * on[..., None], s) / np.maximum(soft(on, s), 1e-4)[..., None]
    odd = bare & (np.linalg.norm((mean(1.2) - mean(wide * 0.05)) * (0.55, 1.3, 1.3), axis=2) > 11)
    odd = cv2.dilate(odd.astype(np.uint8), np.ones((3, 3), np.uint8))
    _, spots, stats, _ = cv2.connectedComponentsWithStats(odd)
    small = stats[:, 4] < 0.006 * odd.size
    small[0] = False
    return small[spots]


def patch_over(photo, hidden, bare, spare=None, one=False):
    """무늬 없는 옷감의 가려진 자리를 채운다. 넓은 색은 둘레에서 이어 오고, 결은 깨끗한 자리의 것을 되접어 얹는다.

    spare = 깨끗한 자리가 좁을 때 쓸 다른 사진의 옷감, one = 한 가지 색 옷감인지
    """
    wide, soft = photo.shape[1], lambda v, s: cv2.GaussianBlur(v, (0, 0), s)
    bare = bare & ~specks(photo, bare)
    on, picture = bare.astype("f4"), photo.astype("f4")
    broad = lambda s: soft(picture * on[..., None], s) / np.maximum(soft(on, s), 1e-4)[..., None]
    calm = broad(wide * 0.03)
    fine, clean = picture - calm, None
    top, left, side = clean_square(bare, np.linalg.norm(fine, axis=2))
    if spare is not None and side < 0.25 * wide:
        clean = spare
    elif side < 0.05 * wide:
        return None
    near = tuple(distance_transform_edt(~bare, return_distances=False, return_indices=True))
    base, sharp = soft(calm[near], wide * 0.02), soft(broad(wide * 0.008)[near], wide * 0.004)
    two = np.linalg.norm(
        (to_lab(np.uint8(np.clip(base, 0, 255))) - to_lab(np.uint8(np.clip(sharp, 0, 255))))[..., 1:].astype(
            "f4"
        ),
        axis=2,
    )
    base = (
        base + (sharp - base) * soft(np.clip(two / 8 - 1, 0, 1), wide * 0.006)[..., None]
    )  # 색이 다른 천이 만나는 줄은 또렷하게 둔다
    if one:
        cloth = np.median(picture[bare], 0)
        base = cloth + 0.35 * (base - cloth)
    if clean is None:
        clean = fine[top : top + side, left : left + side]
        clean = clean - clean.mean((0, 1))
    fold = lambda at, m: np.abs((at + m - 1) % (2 * m - 2) - (m - 1))
    down, across = np.arange(photo.shape[0])[:, None], np.arange(photo.shape[1])[None]
    grain = clean[fold(down, len(clean)), fold(across, clean.shape[1])]
    edge = soft(
        cv2.dilate(hidden.astype(np.uint8), np.ones((3, 3), np.uint8)).astype("f4"), max(1.0, wide * 0.004)
    )[..., None]
    edge = np.where(hidden[..., None], 1, np.clip(edge * 1.4, 0, 1))
    return np.uint8(np.clip(picture * (1 - edge) + (base + grain) * edge, 0, 255))


def calm_spots(photo, hidden, bare, spare=None):
    """가려진 자리 가운데 둘레의 옷감이 한 가지 색인 곳만 그 옷감으로 채운다. 돌려주는 값: 사진, 아직 못 채운 자리"""
    lab, wide = to_lab(cv2.GaussianBlur(photo, (0, 0), 1.5)), photo.shape[1]
    count, spots = cv2.connectedComponents(hidden.astype(np.uint8))
    left, reach = hidden.copy(), np.ones((2 * round(0.05 * wide) + 1,) * 2, np.uint8)
    for n in range(1, count):
        spot = spots == n
        ring = (cv2.dilate(spot.astype(np.uint8), reach) > 0) & bare
        if spot.sum() < 0.004 * hidden.size or ring.sum() < 0.12 * spot.sum():
            continue
        near = np.linalg.norm((lab - np.median(lab[ring], 0)) * (0.55, 1.3, 1.3), axis=2) < 15
        if (near & ring).sum() < 0.6 * ring.sum():
            continue
        done = patch_over(photo, spot, bare & near, spare, True)
        if done is not None:
            photo, left = done, left & ~spot
    return photo, left


def fold_over(photo, hidden, bare, plain=None, spare=None):
    """가려진 자리(hidden)를 옷감(bare)으로 채운다.

    무늬 없는 천은 patch_over로, 줄무늬나 체크는 사진의 같은 줄을 되접어 가로줄이 이어지게 한다.
    줄에 남은 옷감이 적으면 가까운 줄에서 가져온다. plain = 무늬 없는 천인지(None이면 사진에서 잰다)
    """
    if not hidden.any():
        return photo
    if cloth_like(photo, bare) < PLAIN if plain is None else plain:
        done = patch_over(photo, hidden, bare, spare, bool(plain))
        if done is not None:
            return done
    if (
        plain is None
    ):  # 무늬 있는 옷이라도 가려진 자리의 둘레가 한 가지 색 천이면(배색 옷의 앞판) 그 색으로 채운다
        photo, hidden = calm_spots(photo, hidden, bare, spare)
        if not hidden.any():
            return photo
    out, wide = photo.copy(), np.maximum((hidden | bare).sum(1), 1)
    free = [np.where(row)[0] for row in bare]
    least = np.maximum(6, 0.07 * wide)
    runs = [
        [r for r in np.split(xs, np.where(np.diff(xs) > 1)[0] + 1) if len(r) > n]
        for xs, n in zip(free, least)
    ]
    ready = np.array([sum(map(len, r)) > 0.2 * w for r, w in zip(runs, wide)])
    if not ready.any():
        return photo
    bands = [r for r in np.split(np.where(ready)[0], np.where(np.diff(np.where(ready)[0]) > 1)[0] + 1)]
    bands = [r for r in bands if len(r) >= 0.5 * max(map(len, bands))]  # 옷감이 넉넉히 이어진 줄들
    for y in np.where(hidden.any(1))[0]:
        source = y
        if not ready[
            y
        ]:  # 옷감이 없는 줄은 가까운 줄들을 위아래로 되접어 채운다. 한 줄만 늘이면 세로로 번진다
            band = min(bands, key=lambda r: max(r[0] - y, y - r[-1], 0))
            deep = (band[0] - y if y < band[0] else y - band[-1]) % max(1, 2 * len(band) - 2)
            deep = min(deep, max(1, 2 * len(band) - 2) - deep)
            source = int(band[0] + deep if y < band[0] else band[-1] - deep)
        xs = np.where(hidden[y])[0]
        far = np.stack([np.maximum(np.maximum(r[0] - xs, xs - r[-1]), 0) for r in runs[source]])
        pick = far.argmin(0)
        for n, run in enumerate(runs[source]):
            at = xs[pick == n]
            span = len(run) - 1
            step = np.where(at < run[0], run[0] - at, np.where(at > run[-1], at - run[-1], 0)) % (2 * span)
            step = np.where(step > span, 2 * span - step, step)
            out[y, at] = photo[
                source, np.where(at < run[0], run[0] + step, np.where(at > run[-1], run[-1] - step, at))
            ]
    rim = cv2.morphologyEx(hidden.astype(np.uint8), cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) > 0
    out[rim] = cv2.GaussianBlur(out, (0, 0), 1.2)[rim]
    return out
