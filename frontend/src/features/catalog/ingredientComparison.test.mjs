import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(`${name.slice(2)}.ts`, src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { loadComparisonProducts, comparisonColumns } = await import("./ingredientComparison.ts");
const { purchaseProduct } = await import("../../entities/product/api.ts");

function product(productId, category = "snack", name = "50g") {
  return {
    productId, category, name: productId, price: 1000, tags: [], sizes: [],
    options: [{ name, stock: 2, extraPrice: 500 }],
  };
}

test("신규 간식과 같은 종류만 중복 없이 두 개까지 조회하고 현재 상품은 다시 요청하지 않는다", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async url => {
    const { pathname, searchParams } = new URL(url, "http://localhost");
    if (pathname === "/api/products") {
      assert.equal(searchParams.get("category"), "snack");
      return Response.json({ items: [
        product("new"), product("food", "food"), product("a"), product("a"), product("b"), product("c"),
      ] });
    }
    calls.push(pathname);
    return Response.json(product(pathname.split("/").at(-1)));
  });
  const others = await loadComparisonProducts("new", "간식", new AbortController().signal);
  assert.deepEqual(calls, ["/api/products/a", "/api/products/b"]);
  const columns = comparisonColumns(purchaseProduct(product("new")), others);
  assert.deepEqual(columns.map(column => column.product.productId), ["new", "a", "b"]);
});

test("상세 조회 실패는 해당 후보만 제외하고 비교 상품이 없으면 빈 목록을 반환한다", async t => {
  let items = [product("gone", "food"), product("other", "food")];
  t.mock.method(globalThis, "fetch", async url => {
    if (url.includes("/products?")) return Response.json({ items });
    if (url.endsWith("/gone")) return new Response(null, { status: 404 });
    return Response.json(product("other", "food"));
  });
  const load = () => loadComparisonProducts("new", "사료", new AbortController().signal);
  const columns = comparisonColumns(purchaseProduct(product("new", "food")), await load());
  assert.deepEqual(columns.map(column => column.product.productId), ["new", "other"]);
  items = [product("new", "food")];
  assert.deepEqual(await load(), []);
});

test("옵션 추가금을 포함하고 용량이 불명확하면 100g당 가격을 추정하지 않는다", () => {
  const column = name => comparisonColumns(purchaseProduct(product("new", "snack", name)), [])[0];
  assert.equal(column("50g").price, "1,500원");
  assert.equal(column("50g").per100g, "3,000원");
  for (const name of ["단일 상품", "0g", "대용량"]) {
    assert.equal(column(name).weight, "확인 필요");
    assert.equal(column(name).per100g, "확인 필요");
  }
});
