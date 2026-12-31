import assert from "node:assert/strict";
import test from "node:test";
import { foodLook } from "./foodLook.ts";

const look = (name, category = "snack") => foodLook({ name, category });

test("이름에서 음식의 종류와 원료를 고른다", () => {
  assert.deepEqual(look("닭가슴살 육포 100g"), { kind: "jerky", tone: "chicken" });
  assert.deepEqual(look("동결건조 연어 트릿"), { kind: "cube", tone: "salmon" });
  assert.deepEqual(look("오리 고구마 스틱"), { kind: "stick", tone: "duck" }); // 먼저 나오는 원료의 색
  assert.deepEqual(look("닭가슴살 스틱"), { kind: "stick", tone: "chicken" });
  assert.deepEqual(look("단호박 비스켓"), { kind: "biscuit", tone: "yellow" });
  assert.deepEqual(look("강아지 간식"), { kind: "cube", tone: "plain" });
});

test("사료는 알갱이, 화식과 캔은 그릇이다", () => {
  assert.deepEqual(look("독 어덜트 사료 2kg", "food"), { kind: "kibble", tone: "plain" });
  assert.deepEqual(look("소고기 화식 100g", "food"), { kind: "bowl", tone: "beef" });
  assert.deepEqual(look("강아지 주식캔 양고기", "food"), { kind: "bowl", tone: "beef" });
  assert.equal(look("연어 사료 3kg+습식 1개", "food").kind, "kibble"); // 덤은 안 본다
});

test("이름에 비슷한 글자가 있어도 속지 않는다", () => {
  assert.equal(look("덴탈껌 오리지널").tone, "plain");
  assert.equal(look("[닭고기 기획전] 북어 트릿").tone, "fish");
});

test("먹는 것이 아니면 떨어뜨리지 않는다", () => {
  for (const name of ["진공 밀폐 사료통 10kg", "강아지 물티슈 100매", "강아지 치약", "비스켓볼 강아지 장난감"]) assert.equal(look(name, "food"), null, name);
});
