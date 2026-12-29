// 뒤에서 볼 때 옷 끝과 꼬리 둘레가 비어 보이지 않는지 본다: 치마 끝 밑의 엉덩이, 올인원의 꼬리 밑동 털.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { makeBack } from "./back.js";
import { rimDistance } from "./cloth-grid.js";
import { withKind } from "./kinds.js";
import { pack } from "./pack.js";
import { readBody, tubeOf } from "./test-dogs.mjs";

const read = (path) =>
  withKind(JSON.parse(readFileSync(new URL(`../../../../public/${path}/item.json`, import.meta.url))));
const cm = (m) => `${(m * 100).toFixed(1)}cm`;
const DOGS = ["pug", "shiba"];

test("치마 끝은 열린 가장자리다. 아니면 그 밑의 엉덩이와 털을 안 보이는 줄 알고 지워 구멍이 뚫린다", () => {
  for (const path of ["product-clothes/tweed-harness-blue", "dress-test/kind-dress"])
    for (const id of DOGS) {
      const item = read(path),
        { parts, rims } = tubeOf(readBody(id), item, item.sizes.at(-1)),
        /** 가장 뒤로 나온 옷감의 점. 치마 옷에서는 치마 끝이다 */
        last = parts
          .flatMap(({ pos }) => Array.from({ length: pos.length / 3 }, (_, v) => pos.slice(v * 3, v * 3 + 3)))
          .reduce((a, b) => (b[2] < a[2] ? b : a)),
        far = rimDistance(rims, ...last);
      assert.ok(far < 0.01, `${path} ${id}: 치마 끝이 열린 가장자리에서 ${cm(far)} 떨어져 있다`);
    }
});

test("올인원을 입어도 꼬리 밑동의 털이 옷에 밀리지 않는다", () => {
  const item = read("product-clothes/fleece-allinone-beige");
  for (const id of DOGS) {
    const bare = readBody(id),
      { parts, body = bare } = tubeOf(bare, item, item.sizes[1]),
      tail = body.at(body.dog.meta.bones.find(({ name }) => name === "tail0").at)[2],
      rings = makeBack(body, pack(body, parts));
    assert.ok(rings, `${id}: 꼬리가 기댈 등이 없다`);
    assert.ok(rings[0].at[2] > tail, `${id}: 등이 꼬리 밑동보다 ${cm(tail - rings[0].at[2])} 뒤까지 이어진다`);
  }
});
