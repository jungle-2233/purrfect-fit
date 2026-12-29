// 사진에서 도톰하게 올린 부품(가죽 띠, 몰딩, 단추, 라벨)과 휘어 도는 끈이 몸이 다른 강아지에서도 옷감 위에 붙는지 본다.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { makeClothGrid } from "./cloth-grid.js";
import { withKind } from "./kinds.js";
import { facing, pack } from "./pack.js";
import { DOGS, readBody, tubeOf } from "./test-dogs.mjs";

const PUBLIC = new URL("../../../../public/product-clothes/", import.meta.url);
const read = (name) => withKind(JSON.parse(readFileSync(new URL(`${name}/item.json`, PUBLIC))));
const ITEMS = readdirSync(PUBLIC, { withFileTypes: true })
  .filter((one) => one.isDirectory())
  .map(({ name }) => [name, read(name)]);
const PADDING = read("padding-a-orange");
const HARNESS = read("harness-padding-orange");
/** 강아지마다 돌아가며 입혀 볼 옷 */
const OTHERS = ["neckwarmer-padding-khaki", "suede-mustang-beige", "tweed-harness-blue", "snowpop-blue"];
const OVER = 0.012; // 부품에서 겉으로 이만큼(m) 안에 옷감이 있으면 파묻힌 것이다
const UNDER = 0.012; // 부품에서 안으로 이만큼(m) 안에 옷감이 없으면 떠 있는 것이다
const BURIED = 0.1; // 파묻혀도 되는 점의 몫. 옷이 접힌 자리에서 몇 점이 스친다
const BRIDGE = 0.3; // 밑에 옷감이 없어도 되는 점의 몫. 배 쪽 여밈단은 몸이 좁은 강아지에서 앞다리 구멍을 건너간다
const SHORT = 8; // 앞다리 구멍에 거의 다 잘린 짧은 몰딩은 재지 않는다(줄 수)

const at = ({ pos, cols }, r, c) => pos.slice((r * cols + c) * 3, (r * cols + c) * 3 + 3);
const far = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
const fitting = ({ sizes }, { fit }) =>
  sizes.find(({ chestCm }) => chestCm >= fit.measured.chestCm) ?? sizes.at(-1);
/** 부품을 뺀 옷에는 없는 조각들 */
const added = (made, plain) => {
  const old = new Set(plain.parts.map(({ pos }) => pos.slice(0, 9).join()));
  return made.parts.filter(({ pos }) => !old.has(pos.slice(0, 9).join()));
};

/** 조각들을 지나는 선을 찾는다 */
const gridOf = (body, parts) => {
  const cloth = pack(body, parts);
  return makeClothGrid(cloth, new Float32Array(cloth.pos.length / 3));
};

/** 부품의 윗면에서 옷감에 덮인 점과, 밑에 옷감도 다른 부품도 없는 점의 몫 */
function seat(body, made, raised, part) {
  const panels = made.parts.filter(({ twins }) => twins?.length === 2),
    cloth = gridOf(body, panels),
    // 단추 밑의 여밈단처럼 부품 위에 놓인 부품도 있다
    below = gridOf(body, [...panels, ...raised.filter((one) => one !== part && one.rows > part.rows)]),
    nor = facing(part.pos, pack(body, [part]).index, [part]);
  const [top, side] = [part.rows, part.cols].map((n) => Math.min(3, (n - 1) >> 1)); // 옷감에 꽂히는 옆면은 뺀다
  let [all, buried, floating] = [0, 0, 0];
  for (let r = top; r < part.rows - top; r++)
    for (let c = side; c < part.cols - side; c++) {
      if (part.edge[(r * part.cols + c) * 2] < 0.9) continue; // 옷감에 꽂히는 옆면과 자수의 빈 자리
      const e = (r * part.cols + c) * 3,
        p = part.pos.slice(e, e + 3),
        to = (long) => p.map((v, k) => v + nor[e + k] * long);
      all++;
      if (cloth.cross(...p, ...to(OVER)) >= 0) buried++;
      if (below.cross(...p, ...to(-UNDER)) < 0) floating++;
    }
  return { buried: buried / all, floating: floating / all };
}

DOGS.forEach((dog, n) => {
  const body = readBody(dog);
  for (const [name, item] of [
    ["padding-a-orange", PADDING],
    [OTHERS[n % OTHERS.length], read(OTHERS[n % OTHERS.length])],
  ])
    test(`${dog} ${name}: 도톰한 부품이 파묻히거나 뜨지 않는다`, () => {
      const size = fitting(item, body),
        made = tubeOf(body, item, size),
        plain = tubeOf(body, { ...item, parts: { ...item.parts, raised: null } }, size),
        own = made.body ?? body,
        raised = added(made, plain);
      assert.ok(raised.length >= item.parts.raised.length - 1, `조각 ${raised.length}개`);
      raised.forEach((part, k) => {
        assert.ok(part.pos.every(Number.isFinite) && part.s.every(Number.isFinite), `${k}번: 자리가 없는 점`);
        assert.equal(part.pos.length, part.cols * part.rows * 3);
        if (part.rows < SHORT) return;
        const { buried, floating } = seat(own, made, raised, part);
        assert.ok(buried <= BURIED, `${k}번: ${Math.round(buried * 100)}%가 파묻혔다`);
        assert.ok(floating <= BRIDGE, `${k}번: ${Math.round(floating * 100)}%가 떠 있다`);
      });
    });

  test(`${dog}: 휘어 도는 끈의 폭이 고르고, 앞지퍼가 목 끝까지 올라간다`, () => {
    const size = fitting(PADDING, body),
      wide = PADDING.parts.straps.find(({ path }) => path).widthCm,
      curved = added(
        tubeOf(body, PADDING, size),
        tubeOf(body, { ...PADDING, parts: { ...PADDING.parts, straps: null } }, size),
      ).filter(({ how, cols, rows }) => how[0] === 3 && rows > cols),
      gaps = curved.flatMap((web) =>
        Array.from({ length: web.rows }, (_, r) => far(at(web, r, 1), at(web, r, web.cols - 2)) * 100),
      );
    assert.ok(
      gaps.some((v) => Math.abs(v - wide) < 0.05),
      `끈이 없다: ${curved.length}장`,
    );
    const { parts } = tubeOf(body, HARNESS, fitting(HARNESS, body)),
      tapes = parts.filter(({ how, cols }) => how[0] === 2 && how[1] === 1 && cols === 7), // 몸판과 세운 목에 하나씩
      ends = parts.filter(({ twins }) => twins?.length === 2).at(-1), // 세운 목
      top = Math.max(...tapes.flatMap((tape) => [tape.rows - 1, 0].map((r) => at(tape, r, 3)[1]))),
      front = Math.max(...Array.from({ length: ends.rows }, (_, r) => at(ends, r, 0)[1]));
    assert.ok(Math.abs(top - front) < 0.012, `지퍼 끝 ${top.toFixed(3)}, 목 끝 ${front.toFixed(3)}`);
  });
});

test("상품 옷의 부품이 쓰는 사진은 모두 무늬 그림에 있다", () => {
  for (const [name, { parts, shape }] of ITEMS)
    for (const { cut, path, at: middle, longCm, wideCm } of [parts?.raised ?? []].flat()) {
      if (cut) assert.ok(shape.fabric.cuts?.[cut], `${name}: ${cut}`);
      assert.ok(wideCm > 0 && (path?.length >= 2 || (middle && longCm > 0)), `${name}: 놓을 자리`);
    }
});
