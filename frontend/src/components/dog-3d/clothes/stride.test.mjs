// 걸을 때 옷이 통통 튀지 않는지 본다. 다리가 몸 밑을 지날 때마다 서 있던 모양으로 돌아가면 한 걸음에 두 번씩 옷이 들렸다 내려앉는다.
import assert from "node:assert/strict";
import test from "node:test";
import { strideShares } from "./stride.js";

const seen = { ahead: [-0.4, -0.35], under: [0.02, -0.03], behind: [0.38, 0.4] },
  STEPS = 200,
  /** 한 걸음 동안 다리 네 개의 각도 */
  walking = (k, walk = 1) =>
    [0, Math.PI, Math.PI, 0].map((late) => Math.sin((k / STEPS) * 2 * Math.PI + late) * 0.42 * walk);

test("걷는 동안 세 모양의 몫을 더하면 늘 걷는 정도와 같다", () => {
  for (const walk of [0, 0.3, 1])
    for (let k = 0; k < STEPS; k++) {
      const { ahead, under, behind } = strideShares(walking(k, walk), seen, walk);
      for (let leg = 0; leg < 4; leg++)
        assert.ok(Math.abs(ahead[leg] + under[leg] + behind[leg] - walk) < 1e-9);
    }
});

test("미리 본 자세에서는 그 자세의 모양만 쓴다", () => {
  for (const name of ["ahead", "under", "behind"]) {
    const [fore, hind] = seen[name],
      shares = strideShares([fore, fore, hind, hind], seen, 1);
    for (const other of ["ahead", "under", "behind"])
      for (const share of shares[other]) assert.ok(Math.abs(share - (other === name ? 1 : 0)) < 1e-9);
  }
});

test("모양의 몫은 뚝 바뀌지 않는다", () => {
  for (let k = 0; k < STEPS; k++) {
    const [now, next] = [k, k + 1].map((at) => strideShares(walking(at), seen, 1));
    for (const name of ["ahead", "under", "behind"])
      now[name].forEach((share, leg) => assert.ok(Math.abs(share - next[name][leg]) < 0.05));
  }
});
