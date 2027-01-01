import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({ resolve: (name, context, next) => next(name.startsWith("@/") ? new URL(`${name.slice(2)}.ts`, src).href : name, context) });
const { clothesToWear } = await import("./closet.ts");

const bought = (productId, option) => ({ orderItemId: productId + option, productId, name: "옷", option, imageUrl: "/a.jpg" });
const ready = (...ids) => new Map(ids.map((id) => [id, "ready"]));

test("3D 옷이 있는 상품만 산 순서대로 남긴다", () => {
  const statuses = new Map([["vest", "ready"], ["feed", "none"], ["new", "making"], ["unknown", null]]);
  const clothes = clothesToWear([bought("new", "M"), bought("feed", "1kg"), bought("unknown", "S"), bought("vest", "S"), bought("missing", "S")], statuses);
  assert.deepEqual(clothes.map(({ productId, isMaking }) => [productId, isMaking]), [["new", true], ["vest", false]]);
});

test("같은 옵션은 한 벌, 다른 옵션은 따로 보인다", () => {
  const clothes = clothesToWear([bought("vest", "블루 S"), bought("vest", "핑크 S"), bought("vest", "블루 S")], ready("vest"));
  assert.deepEqual(clothes.map(({ option }) => option), ["블루 S", "핑크 S"]);
});

test("산 옵션의 이름에서 색과 사이즈를 읽는다", () => {
  const look = (option) => {
    const [{ color, sizeLabel }] = clothesToWear([bought("vest", option)], ready("vest"));
    return [color, sizeLabel];
  };
  assert.deepEqual(look("블루 M"), ["블루", "M"]);
  assert.deepEqual(look("[품절] 레드 도트 L (813150150)"), ["레드 도트", "L"]);
  assert.deepEqual(look("S"), [null, "S"]);
  assert.deepEqual(look("S (1~4kg)"), [null, "S"]);
});
