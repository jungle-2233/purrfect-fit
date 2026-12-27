// 부품이 옷감에 파묻히지 않는지, 목 뒤에서 옷감이 접히지 않는지, 모자 안감 위로 몸판이 비치지 않는지, 줄무늬가 이어지는지 강아지마다 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { makeClothGrid } from "./cloth-grid.js";
import { COLS } from "./grid.js";
import { withKind } from "./kinds.js";
import { facing, pack } from "./pack.js";
import { DOGS, readBody, tubeOf } from "./test-dogs.mjs";

const PUBLIC = new URL("../../../../public/dress-test/", import.meta.url);
const read = (kind) => withKind(JSON.parse(readFileSync(new URL(`kind-${kind}/item.json`, PUBLIC))));
const CLOTHES = ["coat", "fleece-zip"].map((kind) => [kind, read(kind)]);
const HOODED = ["hoodie", "padding-hood"].map((kind) => [kind, read(kind)]);
const TEE = read("tee");
const OVER = 0.012; // 부품에서 겉으로 이만큼(m) 안에 옷감이 있으면 파묻힌 것이다
const LEAST = 0.1; // 목 뒤에서 옷감이 한 줄 내려갈 때 둘레의 방향으로 나아가는 몫. 0보다 작으면 되돌아 접힌 것이다
const HOOD = 81; // 모자 조각의 칸 수
const LINED = 50; // 모자 안감이 몸판의 끝을 덮어야 하는 칸. 등 가운데에서 여기까지다. 목 앞쪽은 모자가 얇아져 몸판이 원래 보인다
const SLIP = 4; // 드러나도 되는 점의 수. 옆솔기에서 3mm쯤 스치는 것은 보이지 않는다
const APART = 0.35; // 줄무늬가 옆솔기에서 어긋나도 되는 길이(cm). 줄 한 개의 폭은 1cm쯤이다
/** 부품에서 겉으로 드러나 있어야 하는 칸. 옷에 꿰매어 내려앉는 가장자리는 뺀다 */
const SEEN = [
  { name: "단추", cols: 21, rows: 6, from: [3, 0], to: [5, 20] },
  { name: "주머니", cols: 17, rows: 17, from: [3, 3], to: [13, 13] },
  { name: "지퍼", cols: 7, rows: 0, from: [4, 2], to: [-8, 4] }, // 줄 수는 옷 길이마다 다르고, 끝은 밑단으로 접힌다
];

const minus = (a, b) => a.map((v, k) => v - b[k]);
const dot = (a, b) => a.reduce((sum, v, k) => sum + v * b[k], 0);
/** 몸판. 몸통을 두르는 조각 가운데 가장 긴 것 */
const panelOf = ({ parts }) =>
  parts.filter(({ twins }) => twins?.length === 2).sort((a, b) => b.rows - a.rows)[0];
const at = ({ pos, cols }, r, c) => pos.slice((r * cols + c) * 3, (r * cols + c) * 3 + 3);

/** 딱 맞는 사이즈부터 more개 더 큰 사이즈까지 */
const sizesFor = ({ sizes }, { fit }, more) => {
  const best = sizes.findIndex(({ chestCm }) => chestCm >= fit.measured.chestCm);
  return best < 0 ? sizes.slice(-1) : sizes.slice(best, best + 1 + more);
};

/** 옷감에 덮인 점이 있는 부품들 */
function buriedIn(body, made) {
  const cloth = pack(body, [panelOf(made)]),
    grid = makeClothGrid(cloth, new Float32Array(cloth.pos.length / 3)),
    found = [];
  for (const part of made.parts) {
    const kind = SEEN.find(({ cols, rows }) => part.cols === cols && (!rows || part.rows === rows));
    if (!kind || part.how?.[1] !== (kind.name === "주머니" ? 1 : part.how?.[1])) continue;
    const { index } = pack(body, [part]),
      nor = facing(part.pos, index, [part]),
      last = kind.to[0] < 0 ? part.rows + kind.to[0] : kind.to[0];
    let [all, under] = [0, 0];
    for (let r = kind.from[0]; r <= last; r++)
      for (let c = kind.from[1]; c <= kind.to[1]; c++) {
        const e = (r * part.cols + c) * 3,
          p = part.pos.slice(e, e + 3),
          end = p.map((v, k) => v + nor[e + k] * OVER);
        all++;
        if (grid.cross(...p, ...end) >= 0) under++;
      }
    if (under) found.push(`${kind.name} ${Math.round((under / all) * 100)}%`);
  }
  return found;
}

/** 목 뒤에서 옷감이 줄마다 얼마나 똑바로 내려가는지. 가장 나쁜 자리의 값(-1~1) */
function straightness(made) {
  const panel = panelOf(made),
    NEAR = 3;
  let worst = 1;
  for (let c = 0; c < panel.cols; c++) {
    if (Math.abs((panel.c[c] % COLS) - COLS / 2) > COLS / 5) continue;
    for (let r = NEAR; r < panel.rows * 0.5; r++) {
      const step = minus(at(panel, r + 1, c), at(panel, r, c)),
        way = minus(at(panel, r + NEAR + 1, c), at(panel, r - NEAR, c));
      worst = Math.min(worst, dot(step, way) / Math.hypot(...step) / Math.hypot(...way));
    }
  }
  return worst;
}

/** 목솔기 둘레에서 모자 안감에 덮이지 않고 드러난 몸판의 점 수. 드러나면 몸판의 색이 안감 위로 조각조각 비친다 */
function bared(body, made) {
  const hood = pack(body, [made.parts.find(({ cols, rows }) => cols === HOOD && rows > 30)]),
    grid = makeClothGrid(hood, new Float32Array(hood.pos.length / 3)),
    panel = panelOf(made),
    neck = made.parts.find((part) => part !== panel && part.twins?.length === 2 && part.rows === 15);
  let count = 0;
  for (const [part, rows] of [
    [panel, 2],
    [neck, neck.rows],
  ])
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < part.cols; c++) {
        const p = at(part, r, c),
          [s, on, far] = body.polar(...p);
        if (Math.abs(on - COLS / 2) > LINED) continue;
        // 목 쪽 위에서 들여다본다
        if (grid.cross(...body.place(s, on, far - 0.0005), ...body.place(s + 0.004, on, far + 0.008)) < 0)
          count++;
      }
  return count;
}

/** 옆솔기의 양쪽에서 무늬가 위아래로 어긋난 길이(cm) */
function apart(made) {
  const panel = panelOf(made),
    { cols, uv, edge } = panel,
    v = (r, c) => uv[(r * cols + c) * 2 + 1],
    top = Math.round(cols / 2),
    [first, last] = [4, panel.rows - 8],
    // 무늬 그림의 높이 1이 몇 cm인지 등 가운데에서 잰다
    long = Array.from({ length: last - first }, (_, k) =>
      Math.hypot(...minus(at(panel, first + k + 1, top), at(panel, first + k, top))),
    ).reduce((a, b) => a + b),
    cm = (long * 100) / Math.abs(v(last, top) - v(first, top));
  let worst = 0;
  for (const [a, b] of panel.twins)
    for (let r = first; r < last; r++)
      if (edge[(r * cols + a) * 2 + 1] > 0.02) worst = Math.max(worst, Math.abs(v(r, a) - v(r, b)) * cm);
  return worst;
}

for (const dog of DOGS) {
  const body = readBody(dog);
  for (const [kind, item] of CLOTHES)
    test(`${dog} ${kind}: 부품이 파묻히지 않고 목 뒤가 접히지 않는다`, () => {
      for (const size of sizesFor(item, body, kind === "coat" ? 2 : 0)) {
        const made = tubeOf(body, item, size);
        assert.deepEqual(buriedIn(made.body ?? body, made), [], size.sizeLabel);
        assert.ok(straightness(made) > LEAST, `${size.sizeLabel}: ${straightness(made).toFixed(2)}`);
      }
    });
  for (const [kind, item] of HOODED)
    test(`${dog} ${kind}: 모자 안감 위로 몸판이 비치지 않는다`, () => {
      const [size] = sizesFor(item, body, 0),
        made = tubeOf(body, item, size);
      const count = bared(made.body ?? body, made);
      assert.ok(count <= SLIP, `${size.sizeLabel}: ${count}개`);
    });
  test(`${dog} tee: 줄무늬가 옆솔기에서 이어진다`, () => {
    const [size] = sizesFor(TEE, body, 0),
      far = apart(tubeOf(body, TEE, size));
    assert.ok(far < APART, `${far.toFixed(2)}cm`);
  });
}
