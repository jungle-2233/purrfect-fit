// 소매 없는 옷의 앞다리 구멍: 위가 둥글고, 양쪽 구멍마다 테두리가 하나씩 둘러지는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { withKind } from "./kinds.js";
import { readBody } from "./test-dogs.mjs";
import { makeTube } from "./tube.js";

const PUBLIC = new URL("../../../../public/dress-test/", import.meta.url),
  body = readBody("shiba"),
  read = (kind) => withKind(JSON.parse(readFileSync(new URL(`kind-${kind}/item.json`, PUBLIC)))),
  AROUND = 73; // 테두리를 도는 점 수(binding.js의 AROUND에 첫 점을 한 번 더)

/** 옷 조각 가운데 테두리만. 다른 조각은 칸 수가 다르다 */
const bindings = (kind, size) => makeTube(body, read(kind), size).parts.filter(({ cols }) => cols === AROUND);

for (const kind of ["padding-vest", "quilted-vest", "reflective-vest", "sleeveless"])
  for (const pick of [0, -1])
    test(`${kind}: 앞다리 구멍의 위가 둥글고 테두리가 양쪽에 있다 (${pick ? "큰" : "작은"} 사이즈)`, () => {
      const made = bindings(kind, read(kind).sizes.at(pick));
      assert.equal(made.length, 2);
      const sides = made.map(({ pos, rows, cols }) => {
        assert.equal(pos.length, rows * cols * 3);
        assert.ok(pos.every(Number.isFinite));
        const rim = Array.from({ length: cols }, (_, k) => pos.slice((cols + k) * 3, (cols + k) * 3 + 3)),
          [top, bottom] = [Math.max(...rim.map((p) => p[1])), Math.min(...rim.map((p) => p[1]))],
          wide = (list) => Math.max(...list.map((p) => p[2])) - Math.min(...list.map((p) => p[2])),
          high = wide(rim.filter((p) => p[1] > top - (top - bottom) * 0.2));
        assert.ok(high > wide(rim) * 0.45, `위가 뾰족하다: ${(high / wide(rim)).toFixed(2)}`);
        return rim.reduce((sum, p) => sum + p[0], 0);
      });
      assert.ok(sides[0] * sides[1] < 0, "두 테두리가 같은 쪽에 있다");
    });

test("소매가 있는 옷에는 테두리를 두르지 않는다", () => {
  assert.equal(bindings("tee", read("tee").sizes[0]).length, 0);
});
