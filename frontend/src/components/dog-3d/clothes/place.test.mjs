// 부품이 짧은 옷에서도 찌그러지거나 겹치지 않는지, 보통 길이의 옷에서는 그대로인지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { withKind } from "./kinds.js";
import { readBody } from "./test-dogs.mjs";
import { makeTube } from "./tube.js";

const PUBLIC = new URL("../../../../public/dress-test/", import.meta.url);
const small = readBody("chihuahua");
const big = readBody("shiba");
const read = (kind, more = {}) =>
  withKind({ ...JSON.parse(readFileSync(new URL(`kind-${kind}/item.json`, PUBLIC))), ...more });
const short = (backCm) => ({ sizeLabel: "XS", neckCm: 21, chestCm: 33, backCm });
const far = (a, b) => Math.hypot(...a.map((v, k) => v - b[k])) * 100;
const at = ({ pos, cols }, r, c) => pos.slice((r * cols + c) * 3, (r * cols + c) * 3 + 3);

/** 단추마다 가운데 자리. 단추 판은 둘레가 20칸이고 옆모습이 6줄이다 */
const buttonsOf = ({ parts }) =>
  parts.filter(({ cols, rows, how }) => cols === 21 && rows === 6 && how[0] === 2).map((part) => at(part, 5, 0));
/** 주머니마다 가운데 줄의 위쪽 절반과 아래쪽 절반의 길이(cm) */
const pocketsOf = ({ parts }) =>
  parts
    .filter(({ cols, rows, open }) => open && cols === 17 && rows === 17)
    .map((part) => [far(at(part, 0, 8), at(part, 8, 8)), far(at(part, 8, 8), at(part, 16, 8))]);

for (const [kind, left] of [
  ["shirt", 3],
  ["raincoat", 1],
])
  test(`${kind}: 등 길이 16cm에서 밑단을 넘는 단추는 없고, 남은 단추는 겹치지 않는다`, () => {
    const item = read(kind);
    const spots = buttonsOf(makeTube(small, item, short(16)));
    assert.equal(spots.length, left);
    spots.forEach((a, i) =>
      spots.slice(i + 1).forEach((b) => assert.ok(far(a, b) > item.parts.buttons.widthCm, `${far(a, b)}cm`)),
    );
  });

for (const kind of ["coat", "raincoat", "shirt", "tweed-vest"])
  test(`${kind}: 보통 길이의 옷은 단추 수가 그대로다`, () => {
    const item = read(kind);
    for (const size of item.sizes)
      assert.equal(buttonsOf(makeTube(big, item, size)).length, item.parts.buttons.atCm.length, size.sizeLabel);
  });

for (const [kind, backCm] of [
  ["hoodie", 16],
  ["coat", 14],
  ["tweed-vest", 14],
])
  test(`${kind}: 등 길이 ${backCm}cm에서도 주머니가 눌리지 않는다`, () => {
    const pockets = pocketsOf(makeTube(small, read(kind), short(backCm)));
    assert.ok(pockets.length > 0);
    for (const [above, below] of pockets) assert.ok(below > above * 0.8, `위 ${above}cm, 아래 ${below}cm`);
  });

for (const [dog, name, backCm] of [
  ["pomeranian", "포메라니안", 16],
  ["maltese", "말티즈", 15],
])
  test(`${name}: 등 길이 ${backCm}cm 코트의 주머니는 앞다리 구멍을 지나 더 올려서 단다`, () => {
    const pockets = pocketsOf(makeTube(readBody(dog), read("coat"), short(backCm)));
    assert.equal(pockets.length, 4); // 주머니 두 개와 덮개 두 개
    for (const [above, below] of pockets) assert.ok(below > above * 0.8, `위 ${above}cm, 아래 ${below}cm`);
  });

test("올려도 들어가지 않는 주머니는 빼고, 그 덮개에 단 단추도 뺀다", () => {
  const item = read("tweed-vest");
  const tall = { ...item, parts: { ...item.parts, pockets: { ...item.parts.pockets, heightCm: 14 } } };
  const made = makeTube(small, tall, short(14));
  assert.equal(pocketsOf(made).length, 0);
  assert.equal(buttonsOf(made).length, 0);
});
