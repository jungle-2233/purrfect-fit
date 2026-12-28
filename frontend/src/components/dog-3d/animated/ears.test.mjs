import assert from "node:assert/strict";
import { test } from "node:test";
import { gatherOf } from "./ears.js";

const EAR = 1;
const AT = [0.05, 0.34, 0.3]; // 귀 관절의 자리(m)

/** 옆으로 open(도)만큼 벌어져 늘어진 납작한 귀와, x = wall에 선 볼. 볼은 바깥(+x)을 본다. */
function makeSkin({ open, wall, side = 1 }) {
  const pos = [];
  const nor = [];
  const bone = [];
  const wgt = [];
  const add = (p, n, id) => {
    pos.push(p[0] * side, p[1], p[2]);
    nor.push(n[0] * 127 * side, n[1] * 127, n[2] * 127, 0);
    bone.push(id, 0, 0, 0);
    wgt.push(255, 0, 0, 0);
  };
  const a = (open * Math.PI) / 180;
  for (let i = 0; i < 20; i++)
    for (let j = 0; j < 10; j++) {
      const down = i * 0.004;
      add([AT[0] + down * Math.sin(a), AT[1] - down * Math.cos(a), AT[2] + (j - 5) * 0.004], [1, 0, 0], EAR);
    }
  for (let y = 0; y < 40; y++)
    for (let z = 0; z < 40; z++)
      add([wall, AT[1] + 0.04 - y * 0.005, AT[2] - 0.08 + z * 0.005], [1, 0, 0], 2);
  return {
    pos: new Float32Array(pos),
    nor: new Int8Array(nor),
    bone: new Uint8Array(bone),
    wgt: new Uint8Array(wgt),
  };
}

test("벌어진 귀는 벌어진 만큼 얼굴 쪽으로 모은다", () => {
  const got = gatherOf(makeSkin({ open: 24, wall: 0.01 }), EAR, AT);
  assert.ok(Math.abs(got - 24) < 1, `${got}`);
});

test("오른쪽 귀도 왼쪽 귀와 같게 모은다", () => {
  const left = gatherOf(makeSkin({ open: 24, wall: 0.01 }), EAR, AT);
  const right = gatherOf(makeSkin({ open: 24, wall: 0.01, side: -1 }), EAR, [-AT[0], AT[1], AT[2]]);
  assert.ok(Math.abs(left - right) < 0.01, `${left} ${right}`);
});

test("볼에 닿으면 덜 모은다", () => {
  const free = gatherOf(makeSkin({ open: 24, wall: 0.01 }), EAR, AT);
  const near = gatherOf(makeSkin({ open: 24, wall: 0.055 }), EAR, AT);
  assert.ok(near < free - 5, `${near} ${free}`);
});

test("벌어지지 않은 귀와 귀가 없는 살은 그대로 둔다", () => {
  assert.equal(gatherOf(makeSkin({ open: -5, wall: 0.01 }), EAR, AT), 0);
  assert.equal(gatherOf(makeSkin({ open: 24, wall: 0.01 }), 7, AT), 0);
});
