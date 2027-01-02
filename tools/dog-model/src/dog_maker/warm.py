"""numba로 쓴 계산(fast.py, ndimage.py)을 한 번씩 불러 기계어로 바꿔 둔다.
처음 부를 때 바꾸느라 모두 십 초쯤 걸리는데, 첫 강아지가 그만큼 기다리지 않게 한다.
바꾼 것은 파일에 남아 다음부터는 1초 안에 읽는다. 이미지를 만들 때(Dockerfile)와 서버를 켤 때(read_photos.ready) 부른다.

실행: python -m dog_maker.warm"""

import numpy as np
from skimage.measure import marching_cubes

from . import cam, fast, mesh, ndimage, shape, stand  # noqa: F401 - 불러와야 fast.PAIRS에 이름이 올라간다

F4, F8 = np.float32, np.float64


def examples():
    """빠른 계산마다 넣어 볼 값들: {이름: [값 묶음, ...]}. 강아지를 만들 때 쓰는 정밀도(float32, float64)를 모두 넣는다.
    tests/test_fast.py도 이 값으로 numpy와 답이 같은지 본다"""
    r = np.random.default_rng(0)
    p = r.normal(0, 0.1, (1300, 3)).astype(F4)  # 강아지만 한 크기에 흩어진 점들
    some = {T: r.normal(0, 1, 1300).astype(T) for T in (F4, F8)}
    ball, tilt = ((0.01, -0.05, 0.02), (0.05, 0.1, 0.06)), shape.rx(14)
    bone = (0.03, -0.1, 0.02), (0.04, 0.09, -0.05)
    ear = r.uniform(-0.04, 0.08, (3, 50, 24)).astype(F4)
    grid = r.normal(0, 0.1, (9, 11, 13)).astype(F4)
    near, share = r.integers(0, 1300, (400, 8)), r.random((400, 8))
    # Pillow의 사진은 고칠 수 없는 배열로 온다. numba는 그것을 다른 모양으로 본다
    photo, alone = r.integers(0, 256, (90, 120, 3), np.uint8), r.random((90, 120)) < 0.7
    photo.flags.writeable = False
    table = np.linspace(0, 1, 256) ** 2.2
    soft, thick = r.random((90, 120)), ndimage.nd.binary_dilation(~alone, iterations=2)
    t, fade = r.random(20).astype(F4), r.random((90, 9)).astype(F4)
    walk = [r.normal(0, s, n).astype(F4) for s, n in ((3, (7, 3)), (1, 7))]
    # 올록볼록한 공의 겉면
    x, y, z = np.meshgrid(*[np.arange(-14, 15, dtype=F4)] * 3, indexing="ij")
    lump = np.sqrt(x * x + y * y + z * z) - 10 + np.sin(x) * np.cos(y / 2)
    ball_ = marching_cubes(lump, 0)[:2]
    # 카메라에서 0.5 떨어진 점들이 사진의 어디에 찍히는지. 카메라를 조금 틀어 둔 데서 찾기 시작한다
    shot, off = np.r_[0.4, -0.2, 0.1, 0.02, 0.01, 0.5], np.r_[0.1, 0.1, 0.1, 0.02, 0.02, 0.1]
    lens = 800.0, 640, 480
    marks = [(q := p[:n].astype(F8), cam.projs(q, shot[None], *lens)[0][0]) for n in (170, 3, 2)]
    marks = [(q, u + r.normal(0, 3, u.shape)) for q, u in marks]
    return {
        "length": [(p,), (p.astype(F8),)],
        "nrm": [(p,), (p.astype(F8),)],
        "step": [(-0.5, 0.7, some[F4]), (0.7, -0.5, some[F8])],
        "smin": [(some[T], some[U][::-1].copy(), 0.3) for T in (F4, F8) for U in (F4, F8)],
        "ell": [(p, *ball), (p, *ball, tilt)],
        "cone": [(p, *bone, 0.03, 0.02), (p, *bone, F8(0.03), F8(0.02))],
        "rcone": [(p, *bone, 0.05, 0.02), (p, *bone, 0.02, 0.05)],
        "leaf": [
            (*ear.astype(T), F4(0.06), 0.03, 0.0044, 0.01, 0.08, 0.56, pinch)
            for T, pinch in ((F4, 0.0), (F4, 0.8), (F8, 0.8))
        ],
        "between": [(grid, r.integers(0, n - 1, 20), t, k) for k, n in enumerate(grid.shape)],
        "within": [(grid, 0.02), (grid, 0.5)],
        "lookup": [(grid, (r.random((1300, 3)) * 14 - 1).astype(F4))],
        "through": [(grid, [r.uniform(-2, 14, (40, 5)).astype(F4) for _ in range(3)], *walk)],
        "blend": [
            (r.random((1300, 3)).astype(T), near, share.astype(U))
            for T, U in ((F4, F4), (F4, F8), (F8, F4), (F8, F8))
        ],
        "mean_of": [(r.random((1300, 3)).astype(T), near) for T in (F4, F8)],
        "pull": [
            (r.random((90, 9, 3)).astype(T), p[:90], near[:90, 0] % 90, fade, 0.3) for T in (F4, F8)
        ],
        "best": [(r.random((60, 50)).astype(F4),)],
        "pick": [(table, photo), (table, photo[:, ::2])],
        "mean_lit": [(photo, table, table**0.2)],
        "paint_out": [(photo.copy(), alone, 205)],
        "body_camera": [(*marks[0], share[:170, 0], 120.0, *lens, shot + off, off, 0.35, 12)],
        "face_camera": [
            (*at, *lens, 9.0, nose, 22.0, eye, 6, 0.5, 0.1, 0.3, two, shot + off, off, 30)
            for at, nose, eye, two in ((marks[1], 45.0, 0, 1.0), (marks[2], 0, -1, 0.0))
        ],
        "fewer": [(*ball_, 1200)],
        "crossed": [(grid,)],
        "middle": [(photo, alone, thick, r.integers(0, 6, (9, 2)), 14)],
        "turns": [(r.normal(0, 1, (7, 3)),)],
        "_settle": [
            (p.astype(T) * 2 + T((0, -0.1, 0.2)), 0.2, -0.1, 0.03, -0.2, 0.3, 0.01, -0.02)
            for T in (F4, F8)
        ],
        "gaussian_filter": [(a, s) for a in (soft, soft.astype(F4), grid) for s in (0.8, 9.0)],
        "binary_erosion": [(alone,)],
        "binary_opening": [(alone,)],
        "binary_fill_holes": [(thick,)],
        "distance_transform_edt": [(alone,), (thick,)],
    }


def warm():
    if not fast.ON:
        return
    values = examples()
    for name, (quick, _) in fast.PAIRS.items():
        for v in values[name]:
            quick(*v)


if __name__ == "__main__":
    warm()
