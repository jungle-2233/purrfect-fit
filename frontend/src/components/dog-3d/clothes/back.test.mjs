// 옷을 한 번도 안 입힌 첫 화면에서 꼬리털이 사라지지 않는지 본다. 통의 반지름(w)이 0이 아니면 셰이더가 꼬리털을 멀리 밀어낸다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { backUniform, RINGS } from "./back.js";

test("옷을 입기 전에는 꼬리털이 기댈 등이 없다", () => {
  const rings = backUniform().value;
  assert.equal(rings.length, RINGS);
  for (const { x, y, z, w } of rings) assert.deepEqual([x, y, z, w], [0, 0, 0, 0]);
});

test("등의 마디 수가 셰이더와 같다", () => {
  const shader = readFileSync(new URL("../animated/dog.js", import.meta.url), "utf8");
  assert.equal(Number(shader.match(/uniform vec4 uBack\[(\d+)\]/)[1]), RINGS);
});
