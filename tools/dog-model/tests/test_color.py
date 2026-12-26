"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

AI 모델과 사진 없이, 색을 칠한 가짜 강아지로 색 읽기만 확인한다.
"""

import unittest

import numpy as np
from PIL import Image

from dog_look.color import read_colors
from dog_look.models import Dog

WHITE, BROWN, DARK_BROWN = (235, 230, 220), (210, 150, 90), (140, 100, 60)


def painted_dog(white: float, dark: float = 0) -> Dog:
    """왼쪽부터 white만큼은 흰 털, 오른쪽 끝 dark만큼은 진한 갈색, 나머지는 갈색 털인 네모난 강아지. 관절은 못 찾은 것으로 둔다."""
    pixels = np.full((300, 400, 3), 128, np.uint8)
    mask = np.zeros((300, 400), bool)
    mask[50:250, 50:350] = True
    pixels[50:250, 50:350] = BROWN
    pixels[50:250, 50 : 50 + round(300 * white)] = WHITE
    pixels[50:250, 350 - round(300 * dark) : 350] = DARK_BROWN
    noise = np.random.default_rng(0).integers(-6, 7, (300, 400, 1))
    image = Image.fromarray(np.clip(pixels + noise, 0, 255).astype(np.uint8))
    return Dog(image, mask, np.zeros((17, 2)), np.zeros(17))


class WhiteShare(unittest.TestCase):
    def test_share_follows_the_visible_area(self):
        for white in (0.25, 0.5, 0.75):
            colors, share, _ = read_colors({"right": painted_dog(white)})
            self.assertAlmostEqual(share, white, delta=0.05)
            self.assertIsNotNone(colors["white"])

    def test_dark_brown_counts_as_colored(self):
        share = read_colors({"right": painted_dog(0.35, dark=0.4)})[1]
        self.assertAlmostEqual(share, 0.35, delta=0.05)

    def test_share_is_the_average_of_the_photos(self):
        dogs = {"right": painted_dog(0.8), "left": painted_dog(0.4)}
        self.assertAlmostEqual(read_colors(dogs)[1], 0.6, delta=0.05)

    def test_side_photos_decide_when_there_are_any(self):
        dogs = {"front": painted_dog(0.8), "right": painted_dog(0.3)}
        self.assertAlmostEqual(read_colors(dogs)[1], 0.3, delta=0.05)
        self.assertAlmostEqual(read_colors({"front": dogs["front"]})[1], 0.8, delta=0.05)

    def test_base_stays_the_colored_fur(self):
        """흰 털이 더 넓어도 base는 색 있는 털이다. 두 색 3D가 이 값을 쓴다."""
        base = read_colors({"right": painted_dog(0.75)})[0]["base"]
        red, _, blue = (int(base[i : i + 2], 16) for i in (1, 3, 5))
        self.assertGreater(red, 2 * blue)

    def test_one_color_has_no_share(self):
        for white in (0, 1):
            colors, share, missing = read_colors({"right": painted_dog(white)})
            self.assertIsNone(share)
            self.assertIsNotNone(colors["base"])
            self.assertIn("white", missing)


if __name__ == "__main__":
    unittest.main()
