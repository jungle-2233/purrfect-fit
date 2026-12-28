"""등 쪽과 배 쪽 사진 두 장으로, 몸통을 한 바퀴 감는 무늬 그림을 만든다.

납작하게 펼친 옷은 앞판과 뒤판의 폭이 같으므로, 그림의 가운데 절반이 등판이고 양쪽 끝의 4분의 1씩이 배판이다.
배 쪽 사진이 없으면 등판의 옆쪽 옷감을 되접어 배를 채운다(짐작).
"""

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter1d, minimum_filter1d

from cover import PLAIN, cloth_like, fold_over, lines_of, paint, see_through
from motifs import lone_motifs
from photo import to_lab
from stripes import match_rows, striped, wrap_stripes
from surface import EDGE, HEIGHT, WIDTH, along, inside, length, read

FOLD = 0.3  # 배 쪽 사진이 없을 때 되접어 쓰는 등판 옆쪽의 폭(등판 폭의 비율)
FAR = 0.07  # 트인 자리를 적을 때 재는 가장 먼 거리(가슴둘레의 비율)
SAME = 16  # 두 사진의 옷감 색이 이보다 가까우면 같은 천을 다른 빛에서 찍은 것으로 보고 색을 맞춘다


def panel_of(face, photo):
    """옷판을 네모로 펼 때의 네 가장자리. flat인 배판은 깊게 파인 밑단을 따라 휘지 않고, 양쪽 옆선의 끝을 이은 곧은 줄까지 편다"""
    line = lines_of(face, photo)
    return (
        line.get("neckSeam", line["neck"]),
        line["left"],
        line["hem"][[0, -1]] if face.get("flat") else line["hem"],
        line["right"],
    )


def flatten(photo, face, seam):
    """옷판 하나를 네모로 편다. 세로 = 목 끝 → 목솔기(seam줄) → 밑단, 가로 = 사진의 왼쪽 → 오른쪽"""
    line, edges = lines_of(face, photo), panel_of(face, photo)
    start = edges[0]
    q = np.linspace(EDGE, 1 - EDGE, WIDTH // 2)[None]
    down = np.linspace(EDGE, 1 - EDGE, HEIGHT - seam)[:, None]
    where = [inside(*edges, down, q)]
    if seam:
        up = np.linspace(1 - 2 * EDGE, 0.02, seam)[:, None]
        up, across = np.broadcast_arrays(up, q)
        where.insert(
            0, (1 - up[..., None]) * along(start, across) + up[..., None] * along(line["neck"], across)
        )
    return read(photo, np.vstack(where))


def even(panel):
    """무늬 없는 한 색 옷의 넓은 그늘을 옅게 한다. 사진관의 조명과 접힌 옆면의 그늘이 그대로 남으면 3D의 빛과 겹쳐 얼룩으로 보인다"""
    if cloth_like(panel, np.ones(panel.shape[:2], bool)) > PLAIN:
        return panel
    lab = to_lab(panel).astype("f4")
    small = cv2.GaussianBlur(
        cv2.resize(lab, (WIDTH // 8, HEIGHT // 4), interpolation=cv2.INTER_AREA), (0, 0), 7
    )
    usual = np.median(small.reshape(-1, 3), 0)
    broad = cv2.resize(small, panel.shape[1::-1], interpolation=cv2.INTER_LINEAR)
    same = np.clip(
        2 - np.linalg.norm((broad - usual)[..., 1:], axis=2) / 7, 0, 1
    )  # 색이 다른 천은 그대로 둔다
    gain = np.clip((usual[0] + 12) / (broad[..., 0] + 12), 0.7, 1.4)
    most = np.interp(usual[0], [50, 110], [1.05, 1.4])  # 검은 가죽의 그늘을 밝히면 잿빛이 된다
    return np.uint8(np.clip(panel * (1 + (np.minimum(gain, most) - 1) * 0.7 * same)[..., None], 0, 255))


def same_light(belly, back):
    """배 쪽 사진이 등 쪽과 다른 빛에서 찍혔으면 배 쪽에 곱해서 맞출 값. 옆선에서 만나는 자리의 밝기와 색을 견준다"""
    rows, near = slice(HEIGHT // 2, HEIGHT * 7 // 8), WIDTH // 24
    a = np.concatenate([belly[rows, :near], belly[rows, -near:]], 1).reshape(-1, 3)
    b = np.concatenate([back[rows, :near], back[rows, -near:]], 1).reshape(-1, 3)
    a, b = np.median(a, 0), np.median(b, 0)
    far = np.linalg.norm(to_lab(np.uint8([[a]]))[0, 0] - to_lab(np.uint8([[b]]))[0, 0])
    return np.ones(3) if far > SAME else np.clip((b + 8) / (a + 8), 0.8, 1.25)


def shine(photo, light):
    return np.uint8(np.clip(photo * light, 0, 255))


def join(front, panel):
    """옆선에서 만나는 배판과 등판의 밝기가 조금 다르면 배판의 옆쪽을 서서히 맞춘다. 천의 색이 다른 자리는 그대로 둔다"""
    width, near = front.shape[1], WIDTH // 40
    out = front.astype("f4")
    fade = np.clip(1 - np.arange(width) / (0.45 * width), 0, 1)
    fade = (fade * fade * (3 - 2 * fade))[None, :, None]
    for flip in (1, -1):  # 배판의 왼쪽 끝은 등판의 오른쪽 끝과 만난다
        here, there = front[:, ::flip][:, :near], panel[:, ::-flip][:, :near]
        a, b = [gaussian_filter1d(np.median(v.astype("f4"), 1), 14, 0) for v in (here, there)]
        gap = np.linalg.norm(
            to_lab(np.uint8(np.clip(a, 0, 255))[None])[0] - to_lab(np.uint8(np.clip(b, 0, 255))[None])[0],
            axis=1,
        )
        some = gaussian_filter1d(minimum_filter1d(np.clip(1.6 - gap / 24, 0, 1), 41), 10)[:, None]
        view = out[:, ::flip]
        view += ((b - a) * some)[:, None] * fade
    return np.uint8(np.clip(out, 0, 255))


def open_map(photos, shown, faces, share):
    """옷감이 없는 자리(어깨끈 사이처럼 트인 곳)를 옷 겉면의 칸마다 가장자리까지의 거리로 적는다.
    거리는 가슴둘레를 1로 보고 -FAR ~ FAR을 글자 0 ~ z로 나눈다. 음수면 트인 자리다(wrap.js의 readOpen)"""
    if not any(face.get("bare") for face in faces.values()):
        return None
    found = {}
    for name, face in faces.items():
        spot = (
            np.uint8(see_through(shown[name])) * 255
            if face.get("bare")
            else np.zeros(photos[name].shape[:2], np.uint8)
        )
        found[name] = flatten(spot, face, 0) > 127
    half = WIDTH // 4
    front = found.get("belly", np.zeros_like(found["back"]))
    empty = np.hstack([front[:, half:], found["back"], front[:, :half]])
    empty = np.hstack([empty] * 3)  # 배 가운데에서 양쪽이 이어진다
    step = (share / HEIGHT, 1 / WIDTH)
    far = distance_transform_edt(~empty, sampling=step) - distance_transform_edt(empty, sampling=step)
    cols, rows = 120, 64
    far = cv2.resize(far[:, WIDTH : 2 * WIDTH].astype("f4"), (cols, rows), interpolation=cv2.INTER_AREA)
    level = np.clip(np.round((far / FAR + 1) / 2 * 35), 0, 35).astype(int).ravel()
    return {
        "cols": cols,
        "far": FAR,
        "map": "".join("0123456789abcdefghijklmnopqrstuvwxyz"[v] for v in level),
    }


def seat(face, photo, points):
    """사진 속 점(px)들이 네모로 편 옷판에서 오는 자리 [가로 0~1, 목솔기 0 ~ 옆선 끝 1]"""
    u, q = np.linspace(0, 1, 161), np.linspace(0, 1, 161)
    grid = inside(*panel_of(face, photo), u[:, None], q[None])
    found = [np.unravel_index(np.hypot(*np.moveaxis(grid - p, -1, 0)).argmin(), (161, 161)) for p in points]
    return np.array([[q[j], u[i]] for i, j in found]).reshape(-1, 2)


def hem_of(face, photo):
    """배판의 밑단이 옆선(0)에서 배 가운데(1)로 가며 목솔기에서 얼마나 떨어져 있는지. 옆선의 길이를 1로 본다"""
    x, y = seat(face, photo, along(lines_of(face, photo)["hem"], np.linspace(0, 1, 160))).T
    reach = np.linspace(0, 0.5, 21)
    halves = []
    for across in (x, 1 - x):
        low = [
            y[np.abs(across - r) < 0.025].min(initial=9) for r in reach
        ]  # 거의 곧게 파인 옆쪽은 목에서 처음 만나는 자리
        on = np.array(low) < 9
        halves.append(np.interp(reach, reach[on], np.array(low)[on]))
    return np.minimum.accumulate(np.r_[1, np.mean(halves, 0)[1:]])


def leg_row(faces, photos, sleeve=None):
    """펼친 옷의 옆선에서 앞다리 구멍의 가운데가 오는 자리. 목솔기 0 ~ 옆선 끝 1. 사진에서 못 읽으면 None"""
    found = []
    if sleeve:
        name = sleeve.get("photo", "back")
        ends = np.array(sleeve["quad"], float)[[0, 3]] * photos[name].shape[1::-1]
        found = seat(faces[name], photos[name], ends)[:, 1]
    elif "belly" in faces:
        face, photo = faces["belly"], photos["belly"]
        spots = [np.mean(hole, 0) * photo.shape[1::-1] for hole in (face.get("holes") or [])[:2]]
        found = seat(face, photo, spots)[:, 1]
    row = float(np.mean(found)) if len(found) else None
    return round(row, 3) if row and 0.1 < row < 0.45 else None


def unwrap(photos, faces, shown, legged=False):
    """photos = { back, belly } 옷감만 남긴 사진, shown = 원래 사진, legged = 바짓다리가 있는지.

    faces = 사진마다 짚은 자리(사진 전체를 1로 본 값)
    - neck, hem: 왼쪽에서 오른쪽, left, right: 목에서 밑단, neckSeam: 세운 목의 솔기
    - holes: 다른 천이 덮은 자리들, marks: 한 번만 나오는 라벨과 단추, plain: 무늬 없는 천인지
    - bare: 어깨가 끈으로만 이어져 배경이 비치는지, flat: 배판을 옆선 끝까지 곧게 펴는지
    돌려주는 값: 무늬 그림, shape, 사이즈표에 없는 치수를 채울 비율, 목솔기의 줄
    """
    back = faces["back"]
    photo = photos["back"]
    line = lines_of(back, photo)
    start = line.get("neckSeam", line["neck"])
    middle = lambda edge: along(edge, 0.5)
    back_px = float(np.hypot(*(middle(line["hem"]) - middle(start))))
    collar_px = float(np.hypot(*(middle(line["neck"]) - middle(start)))) if "neckSeam" in line else 0
    collar = collar_px / (collar_px + back_px)
    seam = round(HEIGHT * collar)
    panel = even(flatten(photo, back, seam))
    us, half = np.linspace(0, 1, 12), WIDTH // 4
    wide = np.hypot(*(along(line["left"], us) - along(line["right"], us)).T)
    most = np.percentile(wide[2:10], 85)

    # 밑단: 등 가운데 → 옆선 → 배 가운데. 등 길이의 몇 배까지 내려오는지
    way = (middle(line["hem"]) - middle(start)) / back_px
    drop = lambda line, t: (along(line["hem"], t) - middle(start)) @ way / back_px
    t = np.linspace(0.5, 1, 9)
    hem = (drop(line, t) + drop(line, 1 - t)) / 2
    shape = {
        "hem": hem.round(3).tolist(),
        "width": np.clip(wide / most, 0, 1.05).round(3).tolist(),
        "collar": round(collar, 3),
        "hemBand": 0,
    }
    share = {
        "back": float(np.clip(back_px / (2 * most), 0.4, 0.95)),
        "neck": (length(start) * 2) / (2 * most),
        "belly": 0.56,
    }

    belly = faces.get("belly")
    if belly:
        photo = photos["belly"]
        front = even(flatten(photo, belly, seam))
        share["light"] = same_light(front, panel)  # 배 쪽 사진에서 떼는 소매와 모자에도 같은 빛을 쓴다
        front = shine(front, share["light"])
        front = match_rows(front, panel, seam)
        line = lines_of(belly, photo)
        width = np.percentile(np.hypot(*(along(line["left"], us) - along(line["right"], us)).T)[2:10], 85)
        # 두 사진에서 같은 자리인 옆선 끝에서부터 배 가운데의 밑단이 얼마나 위에 있는지
        corner = (line["hem"][0] + line["hem"][-1]) / 2
        down = np.array([-(line["hem"][-1] - line["hem"][0])[1], (line["hem"][-1] - line["hem"][0])[0]])
        down = down / np.hypot(*down)
        rise = ((corner - along(line["hem"], np.linspace(0, 1, 33))) @ down) * most / width / back_px
        rise = np.interp(np.linspace(0, 0.5, 9), np.linspace(0, 1, 33), (rise + rise[::-1]) / 2)
        share["belly"] = float(np.clip(hem[-1] - rise[-1], 0.3, 1))
        if belly.get("flat"):
            down = hem_of(belly, photo)
            share["belly"] = float(np.clip(hem[-1] * down[-1], 0.3, 1))
            if not legged and down[-1] < 0.97:  # 올인원의 배 쪽은 바지가 이어지는 자리라 완만하게 둔다
                rise = 1 - down
        if rise[-1] > 0.03:
            shape["rise"] = (
                np.maximum.accumulate(np.clip(rise / rise[-1], 0, 1)).round(3).tolist()
            )  # 옆선 0 ~ 배 가운데 1
    if not belly:  # 배 쪽 사진이 없으면 등판 옷감을 되접어 쓴다
        photo, shape["whole"] = photos["back"], True
        line = lines_of(back, photo)
        whole = [np.vstack([line["neck"], line["right"], line["hem"][::-1], line["left"][::-1]])]
        on = cv2.erode(paint(whole, photo.shape[:2]), np.ones((9, 9), np.uint8)) > 0
        # 라벨과 주머니, 큰 그림은 배에 되풀이하지 않는다
        once = (
            paint([np.array(s, float) * photo.shape[1::-1] for s in back.get("marks") or []], photo.shape[:2])
            > 0
        )
        once |= lone_motifs(photo, on & ~once)
        plain = (
            flatten(fold_over(photo, once, on & ~once, back.get("plain")), back, seam)
            if once.any()
            else panel
        )
        turn = np.linspace(0, 1, WIDTH // 2)  # 배판의 왼쪽 → 오른쪽
        away = np.minimum(turn, 1 - turn) * 2  # 옆선 0 ~ 배 가운데 1
        far = np.abs((away + FOLD) % (2 * FOLD) - FOLD)
        far = np.round(np.clip(far, 0.01, 1) * (WIDTH // 2 - 1)).astype(int)
        front = np.where((turn < 0.5)[None, :, None], plain[:, ::-1][:, far], plain[:, far])
        if striped(panel[seam:]):
            front = np.vstack([front[:seam], wrap_stripes(plain[seam:])])
    front = join(front, panel)
    hollow = open_map(photos, shown, faces, back_px / (2 * most))
    if hollow:
        shape["open"] = hollow
    # 배 쪽에서 보면 왼쪽이 강아지의 오른쪽이다
    sheet = np.hstack([front[:, half:], panel, front[:, :half]])
    return sheet, shape, share, seam
