// 종류마다 견본 한 벌을 실제 강아지에게 입혀, 부품까지 빠짐없이 만들어지는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { KINDS, withKind } from "./kinds.js";
import { readBody } from "./test-dogs.mjs";
import { makeTube } from "./tube.js";

const PUBLIC = new URL("../../../../public/dress-test/", import.meta.url),
  samples = Object.keys(KINDS).filter((kind) => kind !== "poncho"), // 판초는 사진에서 잰 비율이 있어야 만든다
  body = readBody("shiba");

for (const kind of samples)
  test(`${KINDS[kind].label}: 작은 사이즈와 큰 사이즈가 모두 만들어진다`, () => {
    const sample = withKind(JSON.parse(readFileSync(new URL(`kind-${kind}/item.json`, PUBLIC))));
    assert.equal(sample.kind, kind);
    for (const size of [sample.sizes[0], sample.sizes.at(-1)]) {
      const { parts } = makeTube(body, sample, size);
      for (const { pos, uv, rows, cols } of parts) {
        assert.equal(pos.length, rows * cols * 3);
        assert.equal(uv.length, rows * cols * 2);
        assert.ok(pos.every(Number.isFinite) && uv.every(Number.isFinite));
      }
    }
  });
