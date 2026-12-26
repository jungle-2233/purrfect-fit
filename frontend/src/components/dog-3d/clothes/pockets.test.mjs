// 주머니와 단추가 몸의 굴곡이 큰 강아지에서도 적힌 크기 그대로, 비뚤어지지 않게 붙는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { withKind } from "./kinds.js";
import { readBody } from "./test-dogs.mjs";
import { makeTube } from "./tube.js";

const PUBLIC = new URL("../../../../public/dress-test/", import.meta.url);
const KINDS = ["coat", "tweed-vest", "hoodie"].map((kind) => [
  kind,
  withKind(JSON.parse(readFileSync(new URL(`kind-${kind}/item.json`, PUBLIC)))),
]);
const at = ({ pos, cols }, r, c) => pos.slice((r * cols + c) * 3, (r * cols + c) * 3 + 3);
const minus = (a, b) => a.map((v, k) => v - b[k]);
const long = (v) => Math.hypot(...v);
/** 칸 1에서 15까지 천을 따라 잰 길이(cm). 옷에 꿰매어 내려앉는 맨 가장자리는 뺀다 */
const along = (spot) => {
  let sum = 0;
  for (let k = 2; k <= 15; k++) sum += long(minus(spot(k), spot(k - 1)));
  return sum * 100;
};
/** 가운데 가로줄과 세로줄이 이루는 각도 */
const corner = (part) => {
  const [a, b] = [minus(at(part, 8, 13), at(part, 8, 3)), minus(at(part, 13, 8), at(part, 3, 8))];
  const turn = a.reduce((sum, v, k) => sum + v * b[k], 0) / long(a) / long(b);
  return (Math.acos(turn) * 180) / Math.PI;
};
const isNear = (cm, goal, name) =>
  assert.ok(Math.abs(cm / goal - 1) < 0.1, `${name} ${cm.toFixed(1)}cm, 적힌 크기 ${goal}cm`);

for (const [dog, name, sizeLabel] of [
  ["maltese", "말티즈", "S"],
  ["pomeranian-trim", "포메라니안(짧은 털)", "S"],
  ["chihuahua", "치와와", "S"],
  ["shiba", "시바견", "XL"],
]) {
  const body = readBody(dog);
  for (const [kind, item] of KINDS)
    test(`${name} ${kind}: 주머니는 적힌 크기의 네모이고 단추는 동그랗다`, () => {
      const { pockets } = item.parts,
        size = item.sizes.find((one) => one.sizeLabel === sizeLabel),
        { parts } = makeTube(body, item, size),
        sewn = parts.filter(({ open, cols, rows }) => open && cols === 17 && rows === 17),
        perPocket = pockets.flapCm ? 2 : 1; // 주머니마다 몸판, 덮개 순서로 온다
      assert.equal(sewn.length, pockets.atCm.length * perPocket);
      sewn.forEach((part, n) => {
        const isFlap = n % perPocket === 1;
        isNear(
          along((k) => at(part, 8, k)),
          pockets.widthCm * (isFlap ? 1.06 : 1),
          "가로",
        );
        if (!isFlap)
          isNear(
            along((k) => at(part, k, 8)),
            pockets.heightCm,
            "세로",
          );
        assert.ok(Math.abs(corner(part) - 90) < 5, `${corner(part).toFixed(0)}도`);
      });
      for (const button of parts.filter(({ cols, rows, how }) => cols === 21 && rows === 6 && how[0] === 2)) {
        const across = Array.from({ length: 10 }, (_, k) =>
          long(minus(at(button, 0, k), at(button, 0, k + 10))),
        );
        assert.ok(Math.max(...across) < Math.min(...across) * 1.03);
      }
    });
}
