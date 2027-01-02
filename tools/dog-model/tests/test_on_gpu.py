"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

GPU로 하는 계산이 CPU로 한 것과 같은 답을 내는지 확인한다. GPU 대신 CPU의 torch로 같은 코드를 돌린다."""

import unittest
from unittest import mock

import numpy as np
import torch
from scipy import ndimage
from scipy.spatial import cKDTree

from dog_maker import coat, fast, like_photo, on_gpu, paint, warm  # noqa: F401 - coat도 fast.THERE에 올린다
from dog_maker.shape import nrm


class OnGpu(unittest.TestCase):
    def setUp(self):
        for name, value in (("ON", True), ("DEVICE", "cpu"), ("WHERE", torch.device("cpu"))):
            self.enterContext(mock.patch.object(on_gpu, name, value))
        self.enterContext(mock.patch.dict(on_gpu._small, clear=True))
        self.r = np.random.default_rng(0)

    def same(self, got, want, **how):
        if isinstance(want, tuple):
            for g, w in zip(got, want, strict=True):
                self.same(g, w, **how)
            return
        self.assertIsInstance(got, (np.ndarray, np.generic))
        self.assertEqual((got.dtype, got.shape), (want.dtype, want.shape))
        np.testing.assert_allclose(got, want, **{"rtol": 1e-4, "atol": 1e-5, **how})

    def test_paints_the_same_as_on_cpu(self):
        r = self.r
        pixels = r.integers(0, 256, (70, 90, 3), np.uint8)
        y, x = np.mgrid[:70, :90]
        mask = np.hypot(y - 35, x - 45) < 30
        unit = lambda *n: (v := r.normal(0, 1, n)) / np.linalg.norm(v, axis=-1, keepdims=True)
        part = lambda n, k: r.dirichlet(np.ones(k), n).astype(np.float32)
        ours, seen = unit(300, 32).astype(np.float32), unit(120, 32).astype(np.float32)
        at, f32 = r.uniform(-0.1, 0.1, (400, 3)), np.float32
        colors = np.log(r.uniform(0.05, 0.9, (120, 3)))
        for work, *values in (
            (paint._bright, pixels[mask], np.array([1.1, 1.0, 0.9]), 1.2),
            (paint._blurred, pixels, mask, np.array([1.1, 1.0, 0.9]), 1.2, 3.0),
            (paint._contrast, pixels, mask, 4.0),
            (
                paint._glow,
                r.integers(-127, 128, (500, 4)).astype(np.int8).reshape(-1),
                np.array([0.3, 0.8, 0.5]),
                r.uniform(0.02, 0.9, (500, 3)),
                r.uniform(0, 0.62, (500, 9)).astype(f32),
            ),
            (paint.alike, ours, seen),
            (paint.nearness, r.uniform(0, 500, (80, 2)), r.uniform(0, 500, (60, 2)), 40.0),
            (
                paint.cell_colors,
                (ours @ seen.T),
                r.uniform(0, 0.2, (300, 120)).astype(f32),
                r.uniform(0, 0.1, 120).astype(f32),
                part(300, 7),
                part(120, 7),
                r.uniform(0, 0.3, 120).astype(f32),
                r.uniform(0, 0.3, 120).astype(f32),
                0.3,
                colors,
            ),
            (
                paint.near_colors,
                np.sort(r.uniform(0, 0.02, (400, 32)), 1),
                r.integers(0, 120, (400, 32)),
                r.uniform(0.3, 1, 120),
                part(120, 7),
                part(400, 7),
                colors,
            ),
            (paint.clear_shade, np.log(r.uniform(0.05, 0.9, (400, 3))), at, r.uniform(0.1, 1, 400)),
            (
                like_photo.photo_zones,
                part(300, len(like_photo.ZONES)),
                (ours @ seen.T),
                np.repeat(["front", "left"], 60),
                np.stack(np.divmod(np.arange(120) % 60, 10), 1),
            ),
        ):
            with self.subTest(work.__name__):
                self.same(on_gpu.run(work)(*values), work(*values))

    def test_finds_the_same_neighbors_as_scipy(self):
        """적을 때는 모두와 견주고, 많을 때는 둘레 칸만 본다. 멀리 떨어진 자리가 있어도 찾는다"""
        r = self.r
        for many, size in ((50, 3), (3000, 3), (3000, 6)):
            at, to = r.normal(0, 0.1, (many, size)), r.normal(0, 0.1, (2500, size))
            to[:5] += 3
            for k in (1, 12):
                with self.subTest(many=many, size=size, k=k):
                    find = on_gpu.run(lambda a, b, k=k: on_gpu.nearest(a, b, k))
                    (far, near), (want, _) = find(at, to), cKDTree(at).query(to, k)
                    self.same(far, want)
                    # 거리가 거의 같은 둘은 차례가 바뀔 수 있어, 번호는 그 자리까지의 거리로 견준다
                    there = np.linalg.norm(
                        at[near].reshape(len(to), -1, size) - to[:, None], axis=2
                    )
                    self.same(there.reshape(far.shape), want)

    def test_fills_like_scipy_when_there_are_too_few(self):
        at, to = self.r.normal(size=(3, 3)), self.r.normal(size=(100, 3))
        self.same(
            on_gpu.run(lambda a, b: on_gpu.nearest(a, b, 5))(at, to), cKDTree(at).query(to, 5)
        )

    def test_blurs_like_scipy(self):
        for shape, sigma in (((60, 80), 2.5), ((20, 30, 25), 0.8), ((9, 70), 6.0)):
            a = self.r.random(shape)
            with self.subTest(shape=shape, sigma=sigma):
                got = on_gpu.run(lambda x, s=sigma: on_gpu.blur(x, s))(a)
                self.same(got, ndimage.gaussian_filter(a, sigma), atol=1e-4)

    def test_does_on_cpu_what_it_does_not_know(self):
        a = self.r.random((40, 5))
        self.same(
            on_gpu.run(lambda x: (np.cumsum(x, 0) + 1, x.cumprod(1), np.argsort(x * 2, 1)))(a),
            (np.cumsum(a, 0) + 1, a.cumprod(1), np.argsort(a, 1)),
        )

    def test_counts_on_cpu_when_the_gpu_fails(self):
        self.enterContext(mock.patch.object(on_gpu, "IS_TRIAL", False))
        for error in (torch.OutOfMemoryError, RuntimeError, TypeError):
            with self.subTest(error.__name__):
                where = []

                def work(a, error=error, where=where):
                    where.append(on_gpu.on())
                    if on_gpu.on():
                        raise error
                    return a + 1

                a = np.arange(100.0)
                with self.assertLogs("dog_maker.on_gpu", "WARNING"):
                    self.same(on_gpu.run(work)(a), a + 1)
                self.assertEqual(where, [True, False])
                self.assertFalse(on_gpu.on())

    def test_does_not_change_what_it_was_given(self):
        """GPU로 보낸 배열을 고쳐도 넣은 배열과 기억해 둔 작은 상수는 그대로다"""

        def work(a, b):
            a[0] = 9
            few = on_gpu.to_gpu(b)
            few[0] = 9
            return a.sum() + few.sum(), on_gpu.to_gpu(b)

        a, b = np.zeros(100), np.zeros(3)
        total, again = on_gpu.run(work)(a, b)
        self.assertEqual((float(total), a.sum(), b.sum(), again.sum()), (18, 0, 0, 0))

    def test_short_versions_are_the_same_as_numpy(self):
        """여러 번 시키던 것을 몇 번으로 줄여 쓴 것(fast_gpu.py)이 numpy로 쓴 식과 같은 답을 낸다"""
        values = warm.examples()
        values["smax"] = values["smin"]
        waves = [(nrm(self.r.normal(0, 1, 3)), 0.06, start) for start in (0.5, 4.0)]
        values["_waves"] = [(values["length"][0][0], waves)]

        def sent(a):
            return [on_gpu.to_gpu(x) for x in a] if name == "through" and type(a) is list else a

        for name, (there, plain) in fast.THERE.items():
            done = 0
            for i, these in enumerate(values[name]):
                want = plain(*these)
                got = on_gpu.run(lambda *a, f=there: f(*map(sent, a)))(*these)
                if got is None:
                    continue  # 정밀도가 섞인 값 같은 것은 numpy로 쓴 식이 한다
                done += 1
                with self.subTest(name, i=i):
                    self.same(got.astype(want.dtype), want, rtol=2e-6, atol=1e-7)
            self.assertGreater(done, 0, name)

    def test_is_plain_numpy_without_gpu(self):
        with mock.patch.object(on_gpu, "ON", False):
            self.assertIs(on_gpu.run(paint._contrast), paint._contrast)


if __name__ == "__main__":
    unittest.main()
