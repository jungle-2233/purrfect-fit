// 털이 짧은 강아지에게 작은 옷을 입혀도 옷 가장자리 바로 밖의 털이 부푼 살에 묻히지 않는지 본다. 묻히면 맨살이 띠처럼 드러난다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { makeClothGrid, rimsOf } from "./cloth-grid.js";
import { coverSkin } from "./cover.js";
import { fitFur } from "./hair.js";
import { withKind } from "./kinds.js";
import { makeNearSkin, skinNormals } from "./near-skin.js";
import { pack } from "./pack.js";
import { PRESS } from "./squeeze.js";
import { readBody, tubeOf } from "./test-dogs.mjs";

const TEE = new URL("../../../../public/dress-test/kind-tee/item.json", import.meta.url);
const STRANDS = 60000; // 앞에서부터 이만큼만 본다. 털은 온몸에 고르게 섞여 있다
const BESIDE = 0.022; // 옷 가장자리에서 이만큼(m) 안에 뿌리가 있는 털
const PUSHED = 0.003; // 살이 이만큼(m) 넘게 부푼 자리
const LEAST = 0.55; // 입기 전에 살에서 떠 있던 높이의 이만큼은 남아야 한다. 고치기 전에는 0.35였고 지금은 0.68이다
const MIDDLE = 4; // 털 한 올의 가운데 점

test("작은 옷에 밀려 부푼 살 위에도 짧은 털이 보인다", () => {
  const bare = readBody("pug"),
    item = withKind(JSON.parse(readFileSync(TEE))),
    { parts, rims, body = bare } = tubeOf(bare, item, item.sizes[0]),
    sewn = pack(body, parts),
    grid = makeClothGrid(sewn, rimsOf(sewn, rims)),
    cover = coverSkin(body, grid, rims),
    { dog, scale } = body,
    { fur, meta } = dog,
    out = new Uint8Array(fur.n * 4),
    press = new Int8Array(fur.n),
    laid = new Uint32Array(fur.n * meta.K),
    moves = { mark() {}, out: new Uint8Array(fur.n * 4) },
    ways = skinNormals(dog.skin),
    list = Array.from({ length: bare.pos.length / 3 }, (_, v) => v),
    before = makeNearSkin(bare.pos, ways, list),
    after = makeNearSkin(body.pos, ways, list);
  fitFur(body, grid, cover, fur, laid, moves, { curl: 1, long: 1 }, out, press, 0, STRANDS);

  let [seen, was, now, hidden] = [0, 0, 0, 0];
  for (let i = 0; i < STRANDS; i++) {
    const b = i * 4,
      far = (press[i] / 127) * PRESS * scale,
      p = body.at([0, 1, 2].map((a) => (fur.root[b + a] / 65535) * meta.size[a] + meta.lo[a])),
      skin = cover.at(...p);
    if (far < PUSHED || skin.covered > 0.5 || skin.rim > BESIDE || out[b]) continue;
    const len = (fur.root[b + 3] / 65535) * dog.reach * scale,
      way = [0, 1, 2].map((a) => fur.nor[b + a] / Math.hypot(...fur.nor.subarray(b, b + 3))),
      /** 털의 가운데가 살에서 떠 있는 높이(m) */
      height = (pts, near, push) => {
        const v = pts[i * meta.K + MIDDLE],
          q = p.map((o, a) => o + (((v >> (9 * a)) & 511) / 255 - 1) * len + way[a] * push);
        return near.find(...q) < 0 ? 0 : near.off;
      };
    seen++;
    was += height(fur.pts, before, 0);
    now += height(out[b + 1] ? laid : fur.pts, after, far);
    if (out[b + 3]) hidden++;
  }
  assert.ok(seen > 100, `옷 가장자리에서 본 털이 ${seen}올뿐이다`);
  assert.ok(
    now > was * LEAST,
    `털이 살에서 떠 있던 높이 ${((was / seen) * 1000).toFixed(2)}mm가 ${((now / seen) * 1000).toFixed(2)}mm로 줄었다`,
  );
  assert.ok(hidden < seen * 0.05, `짧은 털 ${seen}올 중 ${hidden}올이 살 뒤로 밀린다`);
});
