// 몸무게가 보통보다 많이 나가는 강아지가 몸집만 커지지 않고 통통해지는지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import { BELLY_RANGE, fitDog, fitPos } from "./fit.js";

const cm = { neckCm: 22, chestCm: 34, backCm: 24, weightKg: 3 }; // 말티즈
const fit = (size, breed = { cm }) => fitDog(size, {}, breed);
/** 허리의 폭(cm) */
const waist = (f) => fitPos(f, [0.05, 0.22, -0.045])[0] * 200;
const near = (a, b, gap) => assert.ok(Math.abs(a - b) <= gap, `${a}와 ${b}`);

test("보통 몸무게면 그 품종의 보통 치수로 나온다", () => {
  const { measured, belly } = fit({ weightKg: 3 });
  for (const part of ["neckCm", "chestCm", "backCm"]) near(measured[part], cm[part], 0.1);
  assert.equal(belly, 1);
});

test("몸무게만 알 때 두 배로 무거우면 몸집은 조금만 커지고 허리가 굵어진다", () => {
  const usual = fit({ weightKg: 3 }),
    heavy = fit({ weightKg: 6 });
  assert.ok(heavy.measured.backCm < usual.measured.backCm * 1.08);
  assert.ok(heavy.scale < usual.scale * 1.08);
  assert.ok(waist(heavy) > waist(usual) * 1.4);
});

test("가슴둘레와 몸무게만 알 때 무거워도 등이 길어져 날씬해 보이지 않는다", () => {
  const usual = fit({ chestCm: 34, weightKg: 3 }),
    heavy = fit({ chestCm: 34, weightKg: 6 });
  near(heavy.measured.chestCm, 34, 0.1);
  assert.ok(heavy.measured.backCm < usual.measured.backCm * 1.1);
  assert.ok(waist(heavy) / heavy.measured.backCm > (waist(usual) / usual.measured.backCm) * 1.2);
});

test("치수를 다 알면 무거워도 목, 가슴, 등은 그대로이고 허리만 굵어진다", () => {
  const usual = fit(cm),
    heavy = fit({ ...cm, weightKg: 6 });
  for (const part of ["neckCm", "chestCm", "backCm"]) near(heavy.measured[part], cm[part], 0.1);
  assert.ok(waist(heavy) > waist(usual) * 1.3);
  assert.equal(heavy.belly, BELLY_RANGE[1]);
});

test("몸무게가 늘면 허리가 갑자기 가늘어지는 곳 없이 굵어진다", () => {
  let before = 0;
  for (let weightKg = 1.5; weightKg <= 12; weightKg += 0.25) {
    const now = waist(fit({ weightKg }));
    assert.ok(now >= before - 0.01, `${weightKg}kg에서 ${before} → ${now}`);
    before = now;
  }
});

test("보통 몸무게를 모르는 강아지는 살이 쪘는지 알 수 없어 몸집이 커진다", () => {
  const heavy = fit({ weightKg: 12.6 }, null);
  assert.equal(heavy.belly, 1);
  near(heavy.scale, Math.cbrt(2), 0.01);
});
