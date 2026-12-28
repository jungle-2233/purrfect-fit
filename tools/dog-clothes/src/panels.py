"""세로로 긴 상세 사진을 사진 조각으로 나누고, 고르기 좋게 번호를 붙여 한 장에 모은다."""

import cv2
import numpy as np

WIDE = 260  # 이 폭으로 줄여서 나눈다(px)
LEAST = 46  # 줄인 사진에서 이보다 작은 조각은 버린다(px)
SAME = 14  # 배경 색과 이만큼 다르면 그림이 있는 줄로 본다
TALL = 1.6  # 폭보다 이만큼 긴 조각은 여러 사진이 빈틈없이 이어진 것으로 보고 더 나눈다
TILE, COLUMNS = 190, 8
MOST = 1600  # 조각의 긴 쪽(px)


def split(photo):
    """배경만 있는 줄과 칸, 사진과 사진이 맞닿은 줄에서 끊어 조각들로 나눈다. 글자뿐인 조각은 버린다. 돌려주는 값: 조각 사진들"""
    height, width = photo.shape[:2]
    scale = WIDE / width
    small = cv2.resize(photo, (WIDE, max(1, round(height * scale))), interpolation=cv2.INTER_AREA)
    boxes = []
    _divide(small, (0, 0, WIDE, small.shape[0]), 0, boxes)
    pieces = []
    for x0, y0, x1, y1 in [part for box in boxes for part in _apart(small, box)]:
        if min(x1 - x0, y1 - y0) < LEAST or x1 - x0 > 6 * (y1 - y0) or _is_text(small[y0:y1, x0:x1]):
            continue
        left, top = int(max(0, (x0 - 2) / scale)), int(max(0, (y0 - 2) / scale))
        piece = photo[top : int((y1 + 2) / scale), left : int((x1 + 2) / scale)]
        shrink = MOST / max(piece.shape[:2])
        if shrink < 1:
            piece = cv2.resize(piece, None, fx=shrink, fy=shrink, interpolation=cv2.INTER_AREA)
        pieces.append(piece)
    return pieces


def likely(pieces, most):
    """조각이 most보다 많으면, 배경이 한 가지 색인 것부터 남긴다. 옷만 펼쳐 찍은 사진은 대개 배경이 깨끗하다. 순서는 그대로 둔다."""
    order = sorted(range(len(pieces)), key=lambda number: -_clean(pieces[number]))
    return [pieces[number] for number in sorted(order[:most])]


def contact_sheet(pieces):
    """조각마다 왼쪽 위에 번호를 붙여 바둑판으로 모은 사진"""
    tiles = []
    for number, piece in enumerate(pieces):
        scale = min(TILE / piece.shape[1], TILE / piece.shape[0])
        size = (max(1, int(piece.shape[1] * scale)), max(1, int(piece.shape[0] * scale)))
        small = cv2.resize(piece, size, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
        tile = np.full((TILE + 30, TILE + 6, 3), 255, np.uint8)
        tile[28 : 28 + small.shape[0], : small.shape[1]] = small
        cv2.rectangle(tile, (0, 0), (TILE + 5, TILE + 29), (120, 120, 120), 1)
        cv2.putText(tile, f"No.{number}", (4, 21), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 255), 2, cv2.LINE_AA)
        tiles.append(tile)
    tiles += [np.full((TILE + 30, TILE + 6, 3), 255, np.uint8)] * (-len(tiles) % COLUMNS)
    return np.vstack([np.hstack(tiles[i : i + COLUMNS]) for i in range(0, len(tiles), COLUMNS)])


def _divide(photo, box, depth, found):
    """가로로, 다시 세로로 번갈아 나눈다. 배경색은 조각 테두리의 색이다."""
    x0, y0, x1, y1 = box
    piece = photo[y0:y1, x0:x1]
    if min(piece.shape[:2]) < 24:
        return
    ground, even = _rim(piece)
    if even < 0.45:  # 배경이 한 색이 아니면 사진 한 장이거나, 여러 사진이 맞닿아 이어진 것
        seams = _seams(piece) if len(piece) > TALL * piece.shape[1] else []
        if not seams:
            found.append(box)
        for start, end in zip([0, *seams], [*seams, len(piece)]) if seams else ():
            _divide(photo, (x0, y0 + start, x1, y0 + end), 0, found)
        return
    busy = np.abs(piece.astype(np.int16) - ground.astype(np.int16)).max(2) > SAME
    for by_rows in (True, False) if depth % 2 == 0 else (False, True):
        runs = _runs(busy.any(1 if by_rows else 0))
        shrinks = runs and runs[0][1] - runs[0][0] < piece.shape[0 if by_rows else 1] - 2
        if len(runs) > 1 or (shrinks and depth < 6):
            for start, end in runs:
                part = (x0, y0 + start, x1, y0 + end) if by_rows else (x0 + start, y0, x0 + end, y1)
                _divide(photo, part, depth + 1, found)
            return
    found.append(box)


def _rim(piece):
    """조각 테두리의 색과, 테두리 가운데 그 색인 비율"""
    rim = np.concatenate([piece[:, 0], piece[:, -1], piece[0], piece[-1]])
    ground = np.median(rim, 0)
    return ground, (np.abs(rim - ground).max(1) < SAME).mean()


def _clean(piece):
    """배경이 한 가지 색인 정도(0~1). 여백 없이 자른 조각도 있어 가장자리보다 조금 안쪽까지 본다."""
    small = cv2.resize(piece, (64, 64), interpolation=cv2.INTER_AREA).astype(np.int16)
    edge = np.concatenate(
        [
            small[:4].reshape(-1, 3),
            small[-4:].reshape(-1, 3),
            small[:, :4].reshape(-1, 3),
            small[:, -4:].reshape(-1, 3),
        ]
    )
    even = (np.abs(edge - np.median(edge, 0)).max(1) < SAME).mean()
    return even * min(1, 2.5 * min(piece.shape[:2]) / max(piece.shape[:2]))


def _seams(piece, least=30):
    """위아래 색이 폭 전체에서 한꺼번에 바뀌는 줄들. 사진과 사진, 사진과 배경이 맞닿은 자리다."""
    jump = np.abs(piece[2:].astype(np.int16) - piece[:-2].astype(np.int16)).max(2) > 22
    share = jump.mean(1)
    seams = []
    for row in np.argsort(-share, kind="stable"):
        if share[row] < 0.6:
            break
        at = int(row) + 1
        if min(at, len(piece) - at, *[abs(at - other) for other in seams]) >= least:
            seams.append(at)
    return sorted(seams)


def _apart(small, box):
    """등 쪽과 배 쪽을 나란히 놓고 찍은 조각을 옷마다 나눈다. 치수를 적은 선이 사이에 있어도 나눈다."""
    x0, y0, x1, y1 = box
    piece = small[y0:y1, x0:x1]
    ground, even = _rim(piece)
    if even < 0.8 or min(piece.shape[:2]) < LEAST:
        return [box]
    busy = np.uint8(np.abs(piece.astype(np.int16) - ground.astype(np.int16)).max(2) > SAME)
    count, _, stats, _ = cv2.connectedComponentsWithStats(
        cv2.morphologyEx(busy, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    )
    big = [
        stats[i, :4]
        for i in range(1, count)
        if stats[i, 3] > 0.55 * len(piece) and stats[i, 4] > 0.45 * stats[i, 2] * stats[i, 3]
    ]
    big.sort(key=lambda stat: stat[0])
    if len(big) < 2 or any(a[0] + a[2] > b[0] for a, b in zip(big, big[1:])):
        return [box]
    # 옆 옷이 걸려 들어오지 않게 두 옷 사이의 가운데에서 끊는다
    cuts = [0, *[(a[0] + a[2] + b[0]) // 2 for a, b in zip(big, big[1:])], x1 - x0]
    return [
        (
            x0 + max(cuts[i], x - 3),
            y0 + max(0, y - 3),
            x0 + min(cuts[i + 1], x + w + 3),
            min(y1, y0 + y + h + 3),
        )
        for i, (x, y, w, h) in enumerate(big)
    ]


def _runs(busy, gap=6):
    """그림이 이어지는 구간들. 빈 줄이 gap보다 길게 이어지면 끊는다."""
    at = np.flatnonzero(busy)
    if not len(at):
        return []
    breaks = np.flatnonzero(np.diff(at) > gap)
    return list(zip(np.r_[at[0], at[breaks + 1]], np.r_[at[breaks], at[-1]] + 1))


def _is_text(piece):
    ground = np.median(np.concatenate([piece[:, 0], piece[:, -1], piece[0], piece[-1]]), 0)
    return (np.abs(piece.astype(np.int16) - ground).max(2) > 30).mean() < 0.12
