// 끼고 남는 부위의 자리가 몸을 재는 자리와 맞는지, 칠했다가 원래 색으로 돌아가는지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import { fitDog } from "../animated/fit.js";
import { clothUniforms } from "./cloth-shader.js";
import { createFitMap } from "./fit-map.js";

for (const chestCm of [28, 60])
  test(`가슴 ${chestCm}cm 강아지에서 재는 선이 칠하는 자리 안에 있다`, () => {
    const U = clothUniforms(),
      map = createFitMap(U);
    map.setFit(fitDog({ neckCm: chestCm * 0.65, chestCm, backCm: chestCm * 0.75 }));
    for (const side of [1, -1]) {
      const { neck, chest, back } = map.lines(side);
      [neck, chest].forEach((line, i) => {
        const { x: y, y: z, z: at, w: width } = U.uSpot.value[i];
        assert.ok(line.length > 5);
        assert.ok(line[0][1] > line.at(-1)[1]);
        for (const p of line) {
          assert.ok(p[0] * side >= 0);
          assert.ok(Math.abs(p[1] * y + p[2] * z - at) < width * 0.45, "진하게 칠하는 폭을 벗어났다");
        }
      });
      assert.ok(back[0][2] < back.at(-1)[2]);
    }
  });

test("칠한 부위만 색이 바뀌고, 다시 칠하지 않으면 원래 색으로 돌아간다", () => {
  const U = clothUniforms(),
    map = createFitMap(U),
    strength = () => U.uMark.value.map(({ w }) => w > 0);
  assert.deepEqual(strength(), [false, false, false], "한 번도 칠하지 않았으면 원래 색이다");
  map.paint([{ part: "chest", paint: "#ff0000" }, { part: "back", paint: null }]);
  assert.deepEqual(strength(), [false, true, false]);
  assert.equal(U.uMark.value[1].x, 1);
  map.paint([]);
  assert.deepEqual(strength(), [false, false, false]);
});
