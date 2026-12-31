"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

numba로 쓴 계산이 numpy, scipy와 끝자리까지 같은 답을 내는지 확인한다. 조금이라도 다르면 3D 강아지의 모습이 바뀔 수 있다."""

import platform
import unittest

import numpy as np

from dog_maker import fast, ndimage, shape, warm

# scipy는 C로 쓴 것이라, 애플 칩에서는 곱하고 더하기를 한 번에 해서 끝자리가 다를 수 있다. 서버와 윈도우는 x86이다
IS_X86 = platform.machine() in ("x86_64", "AMD64")


class Same(unittest.TestCase):
    def same(self, got, want):
        if isinstance(want, tuple):
            for g, w in zip(got, want, strict=True):
                self.same(g, w)
            return
        got, want = np.asarray(got), np.asarray(want)
        self.assertEqual((got.dtype, got.shape), (want.dtype, want.shape))
        if IS_X86:
            np.testing.assert_array_equal(got, want)
        else:
            np.testing.assert_allclose(got, want, rtol=1e-6, atol=1e-7)

    def test_same_as_numpy(self):
        one, two = warm.examples(), warm.examples()  # 받은 배열을 바로 고치는 계산이 있어 따로 준다
        self.assertEqual(set(fast.PAIRS) - set(one), set(), "warm.examples에 넣어 볼 값이 없다")
        for name, (quick, plain) in fast.PAIRS.items():
            for i, values in enumerate(one[name]):
                with self.subTest(name, i=i):
                    got = quick(*values)
                    self.assertIsNotNone(got, "빠른 것이 계산하지 않았다")
                    self.same(got, plain(*two[name][i]))

    def test_edges(self):
        """값이 끝에 걸릴 때: 겹친 점, 0과 1, 격자의 가장자리, 아주 작은 그림"""
        p = np.zeros((3, 3), np.float32)
        ends = np.float32([-1, 0, 0.5, 1, 2])
        grid = np.arange(24, dtype=np.float32).reshape(2, 3, 4)
        corners = np.float32([[0, 0, 0], [1, 2, 3], [-1, -1, -1], [5, 5, 5], [1, 0.5, 3]])
        tiny = np.float32([[1, 5, 2]])
        full, empty = np.ones((5, 6), bool), np.zeros((5, 6), bool)
        for name, *values in (
            ("nrm", p),
            ("ell", p, (0, 0, 0), (1, 1, 1)),
            ("cone", p, (0, 0, 0), (0, 0, 1), 0.1, 0.1),
            ("rcone", p, (0, 0, 0), (0, 0, 1), 0.1, 0.1),
            ("step", 0, 1, ends),
            ("smin", ends, ends.copy(), 0.1),
            ("lookup", grid, corners),
            ("gaussian_filter", tiny, 3.0),
            *((n, a) for a in (full, empty) for n in ("binary_opening", "binary_fill_holes")),
        ):
            with self.subTest(name):
                quick, plain = fast.PAIRS[name]
                self.same(quick(*values), plain(*values))

    def test_repeated(self):
        """여러 번 깎고 불리는 것"""
        spots = np.random.default_rng(1).random((60, 80)) < 0.97
        for name in ("binary_erosion", "binary_opening"):
            for n in (1, 2, 5):
                quick, plain = fast.PAIRS[name]
                self.same(quick(spots, iterations=n), plain(spots, iterations=n))

    def test_unknown_goes_to_numpy(self):
        """빠른 것이 모르는 값은 numpy와 scipy가 그대로 계산한다"""
        point = np.array([0.1, 0.2, 0.3])
        self.same(
            shape.ell(point, (0, 0, 0), (1, 1, 1)),
            fast.PAIRS["ell"][1](point, (0, 0, 0), (1, 1, 1)),
        )
        self.assertEqual(float(shape.step(0, 1, 0.5)), 0.5)
        whole = np.arange(12).reshape(3, 4)
        self.same(ndimage.gaussian_filter(whole, 1.0), ndimage.nd.gaussian_filter(whole, 1.0))
        self.assertIs(ndimage.label, ndimage.nd.label)


if __name__ == "__main__":
    unittest.main()
