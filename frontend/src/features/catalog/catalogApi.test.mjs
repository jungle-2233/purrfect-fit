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
const { loadHomeShelves } = await import("./homeShelves.ts");
const { comparisonProduct, loadCandidates, relatedItems } = await import("./comparisonCatalog.ts");
const { findAlternatives, verdictIds } = await import("./alternatives.ts");
const { productImage } = await import("../../entities/product/api.ts");

const wise = "5b4e1281-9a46-4875-a379-c5d4f50f1d32";
const salmon = "78053124-716c-4225-b213-6edc4ff471b8";
const mixed = "77f84592-62d9-4678-b651-f348caf07544";
const vest = "346ba003-5e4d-442b-8106-35aca50c8913";
const coat = "dc649206-ff08-444f-b4e7-a23091e6b809";
const originalVest = "310964d8-623b-406e-8e6c-61180748e307";
const product = (productId, category, price, name) => ({
  productId, category, price, name, brand: "시연용", reviewCount: 0, isSoldOut: false,
  tags: [], sizes: [], ingredients: [], rawIngredients: null, imageUrl: "/home/sample.png",
  options: [{ name: category === "food" ? "1kg" : "M", stock: 1, extraPrice: 0, optionId: productId + "-option" }],
});
const rows = [
  product(wise, "food", 26900, "기존 사료"), product(salmon, "food", 28000, "연어 사료"),
  product(mixed, "food", 25000, "혼합 사료"),
  { ...product(vest, "clothes", 39000, "조끼"), reviewCount: 4, imageUrl: "/products/" + originalVest + "/main.png" },
  product(coat, "clothes", 50000, "무스탕"),
];

function serve(t, data, size = 20) {
  const pages = [];
  t.mock.method(globalThis, "fetch", async input => {
    const url = new URL(input, "http://localhost");
    if (url.pathname === "/api/products") {
      const category = url.searchParams.get("category");
      const matches = data.filter(row => !category || row.category === category);
      const page = Number(url.searchParams.get("page"));
      pages.push(page);
      return Response.json({ page, pageSize: size, total: matches.length, items: matches.slice((page - 1) * size, page * size) });
    }
    const row = data.find(item => url.pathname === "/api/products/" + item.productId);
    return row ? Response.json(row) : new Response(null, { status: 404 });
  });
  return pages;
}

test("데모 홈은 API의 다섯 ID를 유지하고 복사된 상품의 이미지만 원본과 공유한다", async t => {
  serve(t, rows);
  const { latest, best, foodSnacks } = await loadHomeShelves();
  assert.deepEqual(latest.map(p => p.productId), [wise, salmon, mixed, vest, coat]);
  assert.deepEqual(foodSnacks.map(p => p.productId), [wise, salmon, mixed]);
  assert.equal(best.all[0].productId, vest);
  assert.equal(best.all[0].reviewCount, 4);
  assert.equal(best.all[0].imageUrl, "/catalog/vest.png");
  assert.equal(best.all[0].price, "39,000원");
  assert.equal(best.walk.length, 0);
  const imageUrl = "https://cdn.example/products/" + originalVest + "/main.png";
  assert.equal(productImage({ productId: vest, imageUrl }), imageUrl);
});

test("사료 비교는 페이지를 넘겨 후보를 찾고 닭 포함 상품을 제외하며 모름과 안전을 구분한다", async t => {
  serve(t, rows, 1);
  const item = comparisonProduct(rows[2]);
  const others = await loadCandidates(rows[2]);
  assert.deepEqual((await relatedItems(rows[2])).map(row => row.productId), [wise, salmon]);
  assert.deepEqual(verdictIds(item, others), [mixed, wise, salmon]);
  const verdicts = {
    [wise]: { verdict: "has", allergens: ["닭"] },
    [mixed]: { verdict: "unknown", reason: "unread_ingredient" },
    [salmon]: { verdict: "safe" },
  };
  const dog = { allergies: ["닭"], allergyStatus: "has" };
  const { picked, excluded } = findAlternatives(item, dog, verdicts, others, {});
  assert.deepEqual(excluded.map(p => p.productId), [wise]);
  assert.equal(picked[0].item.productId, salmon);
  assert.equal(picked[0].item.selected, "1kg");
  assert.equal(picked[0].fit.recommended, false);
  const summary = { [salmon]: { appetite: { well: 3, some: 1 } } };
  assert.equal(findAlternatives(item, dog, verdicts, others, summary).picked[0].fit.goodCount, 3);
  const choices = findAlternatives(others[0], dog, verdicts, [item, others[1]], {});
  assert.deepEqual(choices.picked.map(p => p.fit.tone), ["good", "check"]);
});

test("목록 품절·상세 재고 소진은 제외하고 기존 상품과 복제 상품의 ID는 구분한다", async t => {
  serve(t, [...rows, { ...rows[3], productId: originalVest },
    { ...rows[3], productId: "sold", isSoldOut: true }, { ...rows[3], productId: "gone", options: [] }]);
  const others = await loadCandidates(rows[4]);
  assert.deepEqual(others.map(item => item.productId), [vest, originalVest]);
  assert.deepEqual(verdictIds(comparisonProduct(rows[4]), others), []);
});

test("상품 조회 실패를 정상 빈 목록으로 바꾸지 않는다", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  await assert.rejects(loadHomeShelves(), { status: 503 });
  await assert.rejects(loadCandidates(rows[0]), { status: 503 });
});

for (const [label, load, limit] of [["연관 상품", relatedItems, 4], ["대체 상품", loadCandidates, 6]]) {
  test(label + " 후보가 부족해도 3페이지의 마지막 상품까지만 읽는다", async t => {
    const data = Array.from({ length: 61 }, (_, i) => ({
      ...rows[1], productId: String(i + 1), isSoldOut: i < 59,
    }));
    const pages = serve(t, data);
    const result = await load(rows[0]);
    assert.deepEqual(pages, [1, 2, 3]);
    assert.deepEqual(result.map(item => item.productId), ["60"]);
  });

  test(label + " 후보 수를 채우면 다음 페이지를 요청하지 않는다", async t => {
    const data = Array.from({ length: 21 }, (_, i) => ({ ...rows[1], productId: String(i) }));
    const pages = serve(t, data);
    assert.equal((await load(rows[0])).length, limit);
    assert.deepEqual(pages, [1]);
  });
}
