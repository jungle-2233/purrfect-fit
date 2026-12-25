// 테스트에서 실제 강아지 파일과 옷 자료를 읽는다. 화면에서는 쓰지 않는다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fitDog } from "../animated/fit.js";
import { makeBody } from "./body.js";
import { makeTube } from "./tube.js";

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

/** id = 강아지 폴더 이름. curly-white는 콩이의 치수로, 나머지는 품종의 보통 치수로 만든다. */
function readBody(id) {
  const mine = id === "curly-white";
  let file = readFileSync(new URL(`${mine ? "dogs" : "breed-test"}/${id}/dog.bin`, PUBLIC));
  if (file[0] === 0x1f && file[1] === 0x8b) file = gunzipSync(file);
  const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.length),
    n = new DataView(data).getUint32(0, true),
    meta = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n))),
    a = {};
  for (const [name, [type, from, length]] of Object.entries(meta.arrays))
    a[name] = new TYPES[type](data, 4 + n + from, length);
  const fur = { n: meta.strands };
  for (const name of ["root", "col", "bone", "wgt", "nor", "pts"]) fur[name] = a[name];
  const skin = { pos: a.sPos, nor: a.sNor, bone: a.sBone, wgt: a.sWgt };
  const breed = { reach: 0.12, ...meta.breed };
  return makeBody({ meta, reach: breed.reach, skin, fur }, fitDog(mine ? KONG : {}, {}, breed));
}

/** 배 가운데 밑단의 높이(cm) */
function hemHeight({ parts }, item) {
  const part = parts[item.shape.hemBand ? 1 : 0]; // 밑단 띠가 있으면 두 번째 조각이 밑단이다
  return part.pos[(part.rows - 3) * part.cols * 3 + 1] * 100; // 마지막 두 줄은 안으로 접힌다
}

/** 옆 사이즈와의 배 밑단 높이 차이가 (가슴둘레 차이 ÷ 2 + 1cm)를 넘지 않는지 본다. 계산이 길어 강아지마다 테스트 파일을 나눠 동시에 돌린다. */
export function checkHems(id) {
  const body = readBody(id);
  for (const item of TUBES) {
    const heights = item.sizes.map((size) => hemHeight(makeTube(body, item, size), item));
    for (let i = 1; i < heights.length; i++) {
      const [before, size] = [item.sizes[i - 1], item.sizes[i]],
        most = (size.chestCm - before.chestCm) / 2 + 1,
        gap = Math.abs(heights[i] - heights[i - 1]);
      assert.ok(gap <= most, `${id} ${item.productId} ${before.sizeLabel}→${size.sizeLabel}: ${gap.toFixed(1)}cm`);
    }
  }
}
