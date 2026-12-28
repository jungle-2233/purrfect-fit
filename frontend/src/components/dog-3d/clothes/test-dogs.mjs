// 테스트에서 실제 강아지 파일과 옷 자료를 읽는다. 화면에서는 쓰지 않는다.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fitDog } from "../animated/fit.js";
import { makeBody } from "./body.js";
import { makeTube } from "./tube.js";
import { finish } from "./turns.js";

const PUBLIC = new URL("../../../../public/", import.meta.url);
const TYPES = {
  float32: Float32Array,
  uint32: Uint32Array,
  uint16: Uint16Array,
  uint8: Uint8Array,
  int8: Int8Array,
};
const KONG = { neckCm: null, chestCm: 38, backCm: 27, weightKg: 4.2 }; // 데모 강아지 콩이의 치수

/** 몸통을 감싸는 옷 네 벌 */
const TUBES = ["1428-cream", "1429-blue", "1531-orange", "1650-cream"].map((name) =>
  JSON.parse(readFileSync(new URL(`dress-test/likalika-${name}/item.json`, PUBLIC))),
);

/** 품종 강아지의 폴더 이름 모두. 새 강아지를 넣으면 저절로 늘어난다 */
export const DOGS = readdirSync(new URL("breed-test/", PUBLIC)).sort();

/** id = 강아지 폴더 이름. 강아지 파일의 머리말(meta)과 배열(a) */
export function readDog(id) {
  const mine = id === "curly-white";
  let file = readFileSync(new URL(`${mine ? "dogs" : "breed-test"}/${id}/dog.bin`, PUBLIC));
  if (file[0] === 0x1f && file[1] === 0x8b) file = gunzipSync(file);
  const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.length),
    n = new DataView(data).getUint32(0, true),
    meta = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n))),
    a = {};
  for (const [name, [type, from, length]] of Object.entries(meta.arrays))
    a[name] = new TYPES[type](data, 4 + n + from, length);
  return { meta, a };
}

/** id = 강아지 폴더 이름. curly-white는 콩이의 치수로, 나머지는 품종의 보통 치수로 만든다. */
export function readBody(id) {
  const { meta, a } = readDog(id);
  const fur = { n: meta.strands };
  for (const name of ["root", "col", "bone", "wgt", "nor", "pts"]) fur[name] = a[name];
  const skin = { pos: a.sPos, nor: a.sNor, bone: a.sBone, wgt: a.sWgt };
  const breed = { reach: 0.12, ...meta.breed };
  return makeBody(
    { meta, reach: breed.reach, skin, fur },
    fitDog(id === "curly-white" ? KONG : {}, {}, breed),
  );
}

/** 몸통을 감싸는 옷 한 벌을 쉬지 않고 만든다 */
export const tubeOf = (body, item, size) => finish(makeTube(body, item, size));

/** 강아지에게 옷(기본은 네 벌)을 사이즈마다 입힌 결과. 계산이 길어 한 번만 하고, 강아지마다 테스트 파일을 나눠 동시에 돌린다. */
export function dressAll(id, clothes = TUBES) {
  const body = readBody(id);
  return clothes.map((item) => ({ item, made: item.sizes.map((size) => tubeOf(body, item, size)) }));
}

/** 배 가운데 밑단의 높이(cm) */
function hemHeight({ parts }) {
  const part = panelsOf(parts).at(-1);
  return part.pos[(part.rows - 3) * part.cols * 3 + 1] * 100; // 마지막 두 줄은 안으로 접힌다
}

/**
 * 한 사이즈 커졌다고 배 밑단이 갑자기 뚝 떨어지지 않는지 본다. 허용치는 가슴둘레 차이의 두 배 + 2cm:
 * 여덟 마리에게 네 벌을 입혀 재 보니 막 헐렁해지는 사이즈에서 가장 많이 처졌다(짧은 털 포메라니안의 1429, 가슴 4cm 차이에 9.1cm).
 */
export function checkHems(dressed) {
  for (const { item, made } of dressed) {
    const heights = made.map(hemHeight);
    for (let i = 1; i < heights.length; i++) {
      const [before, size] = [item.sizes[i - 1], item.sizes[i]],
        most = (size.chestCm - before.chestCm) * 2 + 2,
        gap = Math.abs(heights[i] - heights[i - 1]);
      assert.ok(gap <= most, `${item.productId} ${before.sizeLabel}→${size.sizeLabel}: ${gap.toFixed(1)}cm`);
    }
  }
}

/** 앞다리 구멍이 양쪽에 하나씩이고, 목솔기나 밑단과 이어지지 않고, 어깨 천이 남아 있는지 본다. */
export function checkArmholes(dressed) {
  for (const { item, made } of dressed)
    made.forEach(({ parts }, i) => {
      const size = item.sizes[i],
        name = `${item.productId} ${size.sizeLabel}`,
        { cols, rows, open, spot } = panelOf(parts);
      assert.equal(countHoles(open, rows, cols), 2, `${name}: 구멍 수`);
      let shoulder = Infinity;
      for (let c = 0; c < cols; c++) {
        assert.ok(!open(rows - 1, c), `${name}: 밑단까지 뚫렸다`);
        let long = 0;
        for (let r = 0; r < rows; r++) {
          if (r) long += Math.hypot(...spot(r, c).map((v, k) => v - spot(r - 1, c)[k]));
          if (open(r, c)) {
            shoulder = Math.min(shoulder, long * 100);
            break;
          }
        }
      }
      assert.ok(shoulder >= Math.min(2, size.backCm * 0.08), `${name}: 어깨 천 ${shoulder.toFixed(1)}cm`);
    });
}

/**
 * 소매 티의 사이즈가 커질 때 소매 끝이 위로 올라가지 않는지 본다. 솔기가 등으로 튀면 한 사이즈만 소매가 사라진다.
 * 허용치 1cm: 13마리에게 입혀 재 보니 이 티는 최대 0.01cm 미만, 종류별 견본까지 소매 옷 12벌은 최대 0.55cm(퍼그의 원피스) 올라갔다.
 * 소매가 사라졌을 때는 4.3cm 올라갔다(짧은 털 포메라니안의 SM→M).
 */
export function checkSleeves(id) {
  for (const { item, made } of dressAll(
    id,
    TUBES.filter(({ templateType }) => templateType === "tshirt"),
  )) {
    const ends = made.map(({ parts }) =>
      Math.min(
        ...parts.map(({ pos }) => pos.reduce((low, v, i) => (i % 3 === 1 ? Math.min(low, v) : low), 9)),
      ),
    );
    for (let i = 1; i < ends.length; i++) {
      const name = `${item.productId} ${item.sizes[i - 1].sizeLabel}→${item.sizes[i].sizeLabel}`,
        up = (ends[i] - ends[i - 1]) * 100;
      assert.ok(up < 1, `${name}: 소매 끝이 ${up.toFixed(1)}cm 올라갔다`);
    }
  }
}

/** 몸통을 한 바퀴 두르는 조각을 위에서부터: 목 시보리(있으면), 몸판, 밑단 띠(있으면). 맨 뒤의 목은 뺀다 */
const panelsOf = (parts) => parts.filter(({ twins }) => twins?.length === 2).slice(0, -1);

/** 목솔기부터 밑단 끝까지 이어진 몸판. 조각의 첫 줄은 앞 조각의 마지막 줄과 같은 자리다 */
function panelOf(parts) {
  const panels = panelsOf(parts),
    lines = panels.flatMap((part, n) => {
      const last = n === panels.length - 1 ? part.rows - 2 : part.rows; // 마지막 두 줄은 안으로 접힌다
      return Array.from({ length: last }, (_, r) => ({ part, r })).slice(n ? 1 : 0);
    }),
    find = (r, c) => [lines[r].part, lines[r].r * lines[r].part.cols + c];
  return {
    cols: panels[0].cols - 1, // 마지막 칸은 첫 칸과 같은 자리다
    rows: lines.length,
    open: (r, c) => {
      const [part, e] = find(r, c);
      return part.edge[e * 2 + 1] < 0;
    },
    spot: (r, c) => {
      const [part, e] = find(r, c);
      return part.pos.slice(e * 3, e * 3 + 3);
    },
  };
}

/** 이어진 칸끼리 묶어서 구멍이 몇 개인지 센다. 칸은 둘레를 따라 한 바퀴 이어져 있다. */
function countHoles(open, rows, cols) {
  const seen = new Set();
  let count = 0;
  for (let e = 0; e < rows * cols; e++) {
    if (seen.has(e) || !open((e / cols) | 0, e % cols)) continue;
    count++;
    const next = [e];
    seen.add(e);
    while (next.length) {
      const at = next.pop(),
        r = (at / cols) | 0,
        c = at % cols;
      for (const [y, x] of [
        [r - 1, c],
        [r + 1, c],
        [r, (c + 1) % cols],
        [r, (c + cols - 1) % cols],
      ]) {
        const to = y * cols + x;
        if (y < 0 || y >= rows || seen.has(to) || !open(y, x)) continue;
        seen.add(to);
        next.push(to);
      }
    }
  }
  return count;
}
