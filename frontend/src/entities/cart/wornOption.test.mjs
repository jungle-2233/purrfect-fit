import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { wornOption } from "../product/wornOption.ts";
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
        const name = wornOption(productId, color, size);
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
  assert.equal(wornOption("other", "핑크", "L"), "L");
});
