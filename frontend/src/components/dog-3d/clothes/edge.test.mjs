// 강아지보다 훨씬 큰 옷은 앞다리 구멍의 가장자리가 접힌다. 그래도 소매의 솔기가 가장자리를 차례로 따라가 벌어지지 않는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AROUND } from "./edge.js";
import { withKind } from "./kinds.js";
import { DOGS, readBody, tubeOf } from "./test-dogs.mjs";

const WIDEST = 0.014; // 이웃한 솔기 점 사이가 이보다 멀면 접힌 곳을 건너뛴 것이다(m)
const items = ["hoodie", "coat"].map((kind) =>
  withKind(
    JSON.parse(
      readFileSync(new URL(`../../../../public/dress-test/kind-${kind}/item.json`, import.meta.url)),
    ),
  ),
);

for (const dog of DOGS)
  test(`${dog}: 가장 큰 옷도 소매의 솔기가 벌어지지 않는다`, () => {
    const body = readBody(dog);
    for (const item of items)
      for (const { net, limb, cols, pos } of tubeOf(body, item, item.sizes.at(-1)).parts) {
        if (!net || !limb || cols !== AROUND + 1) continue;
        // 맨 앞줄은 몸판 밑의 시접이고, 그다음 줄이 솔기다
        const at = (c) => pos.slice((cols + c) * 3, (cols + c) * 3 + 3);
        for (let c = 0; c < AROUND; c++) {
          const far = Math.hypot(...at(c).map((v, k) => v - at(c + 1)[k]));
          assert.ok(far < WIDEST, `${item.kind}: 솔기 ${c}번째 칸이 ${(far * 1000).toFixed(1)}mm`);
        }
      }
  });
