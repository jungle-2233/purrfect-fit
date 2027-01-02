// 옷이 몸보다 클수록 천이 더 출렁이고, 맞는 옷은 가만히 있고, 출렁여도 남는 천만큼을 넘지 않는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Motion } from "../animated/motion.js";
import { makeDress } from "./dress.js";
import { withKind } from "./kinds.js";
import { createSwing, swingUniforms } from "./swing.js";
import { readBody } from "./test-dogs.mjs";
import { finish } from "./turns.js";

const FILE = new URL("../../../../public/dress-test/kind-sweatshirt/item.json", import.meta.url),
  item = withKind(JSON.parse(readFileSync(FILE))),
  body = readBody("curly-white"),
  { meta } = body.dog,
  { fit } = body,
  chest = fit.measured.chestCm,
  MOUTH = [0, 0.272, 0.285],
  base = { ...item.sizes.find((size) => size.chestCm > chest), neckCm: fit.want.neckCm + 2, backCm: fit.want.backCm },
  /** 가슴둘레가 강아지보다 ease(cm) 큰 사이즈 */
  sized = (ease) => ({ ...base, chestCm: chest + ease }),
  puppet = () => {
    const one = new Motion(meta.bones);
    one.resize(meta.bones.map((bone) => ({ ...bone, at: body.at(bone.at) })), fit.scale, fit.legs, body.at(MOUTH));
    return one;
  },
  slackOf = (size) => finish(makeDress(body, puppet(), item, size)).slack,
  [loose, huge] = [8, 14].map((ease) => slackOf(sized(ease)));

/** 몸을 털고 가만히 선다. 매 장면 seen(옮긴 거리들, 몇 초째) */
function shake(slack, seconds, seen, dt = 1 / 60) {
  const U = swingUniforms(),
    swing = createSwing(slack, U),
    dog = puppet();
  swing.put();
  dog.play("shake");
  for (let t = 0; t < seconds; t += dt) {
    dog.left = 9; // 다른 몸짓을 저절로 시작하지 않는다
    dog.update(dt);
    swing.update(dog.now, dt, 0, dog.at);
    seen(U.uSwing.value.image.data, t, U);
  }
  return { swing, U, dog };
}
const farOf = (data, k) => Math.hypot(data[k * 4], data[k * 4 + 1], data[k * 4 + 2]);
function mostOf(slack, seconds = 1.2) {
  let most = 0;
  shake(slack, seconds, (data) => {
    for (let k = 0; k < slack.loose.length; k++) most = Math.max(most, farOf(data, k));
  });
  return most;
}

test("맞는 옷은 흔들지 않고, 클수록 많이 출렁인다", () => {
  for (const ease of [1, 5, 7.5]) assert.equal(slackOf(sized(ease)), null, `가슴 여유 ${ease}cm`);
  const [some, much] = [loose, huge].map((slack) => mostOf(slack));
  assert.ok(some > 0.003, `${some}`);
  assert.ok(much > some * 1.2, `${some} ${much}`);
});

test("목이나 등만 커도 흔들리고, 조절되는 옷은 몸에 맞게 조인 것으로 본다", () => {
  const size = sized(4),
    { neckCm, backCm } = fit.want;
  assert.ok(slackOf({ ...size, neckCm: neckCm + 7 }));
  assert.ok(slackOf({ ...size, backCm: backCm + 7 }));
  assert.equal(slackOf({ ...size, neckMinCm: neckCm - 2, neckCm: neckCm + 7 }), null);
});

test("아무리 털어도 남는 천만큼을 넘지 않는다", () => {
  const { room } = huge,
    limit = huge.loose.map((_, k) => Math.hypot(Math.max(room[k * 3], room[k * 3 + 1]), room[k * 3 + 2])),
    joined = new Set([...huge.seams.map(({ knot }) => knot), ...huge.same]); // 이웃을 따라가는 매듭은 이웃의 몫을 쓴다
  shake(huge, 1.2, (data) => {
    for (let k = 0; k < limit.length; k++) if (!joined.has(k)) assert.ok(farOf(data, k) <= limit[k] + 1e-6);
  });
});

test("겹친 매듭은 똑같이 움직여 금이 가지 않는다", () => {
  const { same } = huge;
  assert.ok(same.length);
  shake(huge, 0.6, (data) => {
    for (let i = 0; i < same.length; i += same[i] + 1)
      for (let m = 2; m <= same[i]; m++)
        for (let q = 0; q < 4; q++) assert.ok(Math.abs(data[same[i + 1] * 4 + q] - data[same[i + m] * 4 + q]) < 1e-6);
  });
});

test("장면이 드문드문 그려져도 터져 나가지 않고, 다 털면 가라앉는다", () => {
  let end = 0;
  shake(
    huge,
    6,
    (data, t) => {
      assert.ok(data.every(Number.isFinite));
      if (t > 5.5) for (let k = 0; k < huge.loose.length; k++) end = Math.max(end, farOf(data, k));
    },
    0.1,
  );
  assert.ok(end < 0.004, `${end}`);
});

test("작게 보여 쉬는 동안은 몸만 따라가고, 다시 커지면 가만히 있던 것처럼 잇는다", () => {
  const { swing, U, dog } = shake(huge, 0.5, () => {});
  assert.ok(U.uSwings.value > 0);
  swing.rest();
  assert.equal(U.uSwings.value, 0);
  swing.update(dog.now, 1 / 60, 0, dog.at);
  assert.ok(U.uSwings.value > 0);
  for (let k = 0; k < huge.loose.length; k++) assert.ok(farOf(U.uSwing.value.image.data, k) < 1e-6);
});
