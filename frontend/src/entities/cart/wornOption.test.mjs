import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { optionGroups, splitSelection, hasSaleColors, isSizeSoldOut, replacementOptions, saleColors, wornOption } from "../product/wornOption.ts";
import { resolveQuickOption } from "./quickAdd.ts";
import { summarize, updateCart, verifyOrder } from "./cart.ts";

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const clothes = read("../../../public/product-clothes/index.json");
const products = read("../../../../backend/app/products/data/products.json");

test("착용 색상과 상세 옵션이 일치하고 같은 사이즈도 색상별로 주문한다", () => {
  let count = 0;
  for (const product of products) {
    const { productId } = product;
    const colors = clothes[productId];
    if (!["prod-dogi-neckwarmer", "prod-dogi-mustang", "prod-fleece-allinone", "prod-dogwag-tweed"]
      .includes(product.sourceProductId)) continue;
    const options = product.options.map((o, i) => ({ ...o, optionId: String(i) }));
    const item = { productId, options, choices: options.map(o => o.name), unitPrice: product.price };
    assert.equal(options.length, colors.length * 3);
    for (const size of ["S", "M", "L"]) {
      let lines = [];
      for (const { color } of colors) {
        const name = wornOption(item, color, size);
        assert.equal(name, `${color} ${size}`);
        const { optionId } = resolveQuickOption(item, name);
        lines = updateCart(lines, { type: "add", productId, optionId, option: name }, [item]);
        count++;
      }
      const order = verifyOrder(lines, summarize(lines, [item]), [item]);
      assert.deepEqual(order.rows.map(r => r.line.option).sort(),
        colors.map(c => `${c.color} ${size}`).sort());
      const first = lines[0];
      const next = updateCart(lines, { type: "add", ...first }, [item]);
      assert.equal(next.find(l => l.optionId === first.optionId).quantity, 2);
      assert.equal(next.length, colors.length);
    }
  }
  assert.equal(count, 45);
  assert.equal(wornOption({ productId: "other", options: [] }, "핑크", "L"), "L");
});

const productId = Object.keys(clothes).find(id => clothes[id].length > 1);
const [first, second] = clothes[productId].map(c => c.color);
const old = { productId, optionId: "old", option: "M", quantity: 2, selected: false };
function detail(names) {
  return { productId, choices: names, unitPrice: 10000,
    options: names.map((name, i) => ({ name, optionId: String(i), stock: 3 })) };
}

test("전환 전에는 착용 색상과 무관하게 실제 판매 사이즈만 담는다", () => {
  const item = detail(["S", "M", "L"]);
  assert.equal(hasSaleColors(item), false);
  assert.deepEqual(saleColors(item, "M"), []);
  assert.equal(resolveQuickOption(item, wornOption(item, first, "M")).optionId, "1");
  item.options[1].stock = 0;
  assert.equal(wornOption(item, second, "M"), "");
  assert.deepEqual(replacementOptions(item, old), []);
});

test("일부 색상이 없거나 품절이어도 사이즈 전용 옵션으로 대체하지 않는다", () => {
  const item = detail(["M", first + " M", second + " S"]);
  item.options[1].stock = 0;
  assert.equal(hasSaleColors(item), true);
  assert.deepEqual(saleColors(item, "M"), []);
  for (const color of [first, second, null]) assert.equal(wornOption(item, color, "M"), "");
  assert.deepEqual(saleColors(item, "S"), [second]);
});

test("이전 장바구니는 같은 사이즈로만 재선택하고 수량과 체크 상태를 유지한다", () => {
  const item = detail([first + " M", second + " L", second + " M"]);
  assert.deepEqual(replacementOptions(item, old), [item.options[0], item.options[2]]);
  assert.deepEqual(replacementOptions(item, { ...old, optionId: "0" }), []);
  assert.deepEqual(replacementOptions(item, { ...old, option: first + " M" }), []);
  const action = { type: "change", line: old, optionId: "2", option: second + " M" };
  const [changed] = updateCart([old], action, [item]);
  assert.deepEqual(changed, { ...old, optionId: "2", option: second + " M" });
  assert.throws(() => updateCart([old, changed], action, [item]), /재고/);
  const reduced = updateCart([old, changed], { type: "quantity", line: old, delta: -1 }, [item]);
  const merged = updateCart(reduced, action, [item]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].quantity, 3);
});

test("색상과 사이즈를 어느 쪽부터 골라도 동일한 옵션만 선택 가능하다", () => {
  const item = detail([first + " S", first + " M", second + " L"]);
  item.options[1].stock = 0;
  const [, sizes] = optionGroups(item, { color: first });
  assert.deepEqual(sizes.buttons.map(b => b.status), ["", "품절", "미판매"]);
  const [colors] = optionGroups(item, { size: "S" });
  assert.equal(colors.buttons[0].option, sizes.buttons[0].option);
  assert.equal(colors.buttons[1].status, "미판매");
  assert.equal(optionGroups(item, { size: "M" })[0].buttons[0].status, "품절");
  assert.deepEqual(splitSelection(item.options[0].name), { color: first, size: "S" });
  assert.equal(optionGroups(item, {})[0].buttons[0].option, undefined);
  assert.ok(sizes.buttons.slice(1).every(b => !b.option));
});

test("다른 행에 이미 담은 수량과 상품 전체 품절을 반영한다", () => {
  const item = detail([first + " M", second + " M"]);
  const [colors] = optionGroups(item, { size: "M" }, 2, new Map([["1", 2]]));
  assert.equal(colors.buttons[1].status, "수량 부족");
  assert.equal(colors.buttons[1].option, undefined);
  const sold = optionGroups({ ...item, soldOut: true }, { size: "M" });
  assert.equal(sold[0].buttons[0].status, "품절");
});

test("사이즈 품절은 [품절] 표시가 붙은 옵션도 찾고, 색상별로 파는 상품은 고른 색상만 본다", () => {
  const plain = { productId: "other", sizes: [{ sizeId: "xl", sizeLabel: "XL" }], options: [
    { optionId: "0", name: "[품절] S", stock: 0 }, { optionId: "1", name: "M", stock: 3 },
    { optionId: "2", name: "[품절] 핑크 XL", stock: 0, sizeId: "xl" }] };
  assert.deepEqual(["S", "M", "L", "XL"].map(size => isSizeSoldOut(plain, null, size)), [true, false, false, true]);
  assert.equal(isSizeSoldOut({ ...plain, soldOut: true }, null, "M"), true);
  const colored = detail([first + " M", second + " M"]);
  colored.options[0].stock = 0;
  assert.equal(isSizeSoldOut(colored, first, "M"), true);
  assert.equal(isSizeSoldOut(colored, second, "M"), false);
});

test("옵션 이름에 몸무게가 붙어 있어도 사이즈에 이어진 옵션을 담는다", () => {
  const bee = { productId: "other", sizes: [{ sizeId: "s", sizeLabel: "S" }, { sizeId: "m", sizeLabel: "M" }], options: [
    { optionId: "1", name: "S (1~4kg)", stock: 3, sizeId: "s" },
    { optionId: "2", name: "빨강 M", stock: 3, sizeId: "m" }, { optionId: "3", name: "파랑 M", stock: 3, sizeId: "m" }] };
  assert.equal(wornOption(bee, null, "S"), "S (1~4kg)");
  assert.equal(wornOption(bee, null, "M"), "M");
  assert.equal(wornOption(bee, null, "L"), "L");
});

test("3D 색상이 여러 개여도 사이즈만 파는 상품의 [품절] M을 색상 옵션으로 읽지 않는다", () => {
  const item = detail(["S", "[품절] M"]);
  item.options[1].stock = 0;
  assert.equal(hasSaleColors(item), false);
  assert.equal(isSizeSoldOut(item, first, "M"), true);
  assert.equal(isSizeSoldOut(item, first, "S"), false);
  assert.equal(wornOption(item, first, "S"), "S");
  const colored = detail([`[품절] ${first} M`]);
  colored.options[0].stock = 0;
  assert.equal(hasSaleColors(colored), true);
  assert.equal(isSizeSoldOut(colored, first, "M"), true);
});

test("신발처럼 S·M·L이 아닌 사이즈도 색상별로 고르고 담는다", () => {
  for (const names of [["S", "XL"], ["FREE"], ["1.5in", "2in"]]) {
    const item = detail([first, second].flatMap(color => names.map(size => `${color} ${size}`)));
    assert.equal(hasSaleColors(item), true);
    for (const size of names) {
      assert.equal(wornOption(item, second, size), `${second} ${size}`);
      assert.deepEqual(saleColors(item, size), [first, second]);
      assert.deepEqual(splitSelection(`${first} ${size}`), { color: first, size });
    }
    const [, sizes] = optionGroups(item, { color: first });
    assert.deepEqual(sizes.buttons.map(b => [b.value, b.status]), names.map(size => [size, ""]));
  }
});

test("옵션 이름 뒤에 판매처 번호가 붙어 있으면 그 이름 그대로 담는다", () => {
  const item = detail([`${first} M (813150150)`, `${second} M (813150149)`, `${second} 2P`]);
  assert.equal(hasSaleColors(item), true);
  assert.equal(wornOption(item, second, "M"), `${second} M (813150149)`);
  assert.equal(wornOption(item, second, "2P"), `${second} 2P`);
  assert.equal(wornOption(item, first, "2P"), "");
  assert.deepEqual(splitSelection(`${first} M (813150150)`), { color: first, size: "M" });
  assert.deepEqual(saleColors(item, "M"), [first, second]);
  item.options[1].stock = 0;
  assert.equal(isSizeSoldOut(item, second, "M"), true);
  assert.equal(isSizeSoldOut(item, first, "M"), false);
});
