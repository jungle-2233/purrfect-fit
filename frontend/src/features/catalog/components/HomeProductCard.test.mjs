import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const dependencies = {
  "next/link": `
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export default ({ href, children }) => createElement("a", { href }, children);
  `,
  "@/components/AssetImage": "export const AssetImage = () => null;",
  "@/components/HeartIcon": "export const HeartIcon = () => null;",
  "@/entities/cart/useQuickAdd": "export const useQuickAdd = () => ({ ready: false });",
  "@/entities/product/useWishlist": "export const useWishlist = () => ({ liked: false });",
  "@/entities/product/wornProduct": "export const wearProduct = () => {};",
};

registerHooks({
  resolve(specifier, context, next) {
    const stub = context.parentURL?.endsWith("/HomeProductCard.tsx") && dependencies[specifier];
    return stub ? { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
      : next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith("/HomeProductCard.tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext,
      },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { HomeProductCard } = await import("./HomeProductCard.tsx");
const product = { productId: "coat", name: "패딩", imageUrl: "/coat.png", price: "20,000원" };

test("홈 맞춤 카드의 상품 링크와 옵션 링크가 모두 같은 반려견과 사이즈를 전달한다", () => {
  const html = renderToStaticMarkup(createElement(HomeProductCard, {
    product,
    personalized: true,
    reason: "L 사이즈 · 목둘레 2cm 여유 · 구매 가능",
    action: "buy_detail",
    recommendation: { petId: "kong", sizeId: "size-l", sizeLabel: "L" },
  }));

  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]), [
    "/products/coat?petId=kong&amp;sizeId=size-l",
    "/products/coat?petId=kong&amp;sizeId=size-l",
  ]);
  assert.match(html, /L 옵션 보기/);
  assert.doesNotMatch(html, /장바구니 담기/);
});

test("먹거리 카드가 사이즈 없이 같은 반려견을 상세에 전달한다", () => {
  const html = renderToStaticMarkup(createElement(HomeProductCard, {
    product: { ...product, productId: "snack" },
    personalized: true,
    reason: "부드러운 간식 선호",
    action: "buy_detail",
    recommendation: { petId: "kong" },
  }));

  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]), [
    "/products/snack?petId=kong",
    "/products/snack?petId=kong",
  ]);
  assert.match(html, /원료 확인하기/);
  assert.doesNotMatch(html, /undefined|사이즈/);
});

test("일반 홈 카드는 원본 이미지와 무관하게 복제 상품 ID로 이동하고 API의 품절·후기 수를 표시한다", () => {
  const productId = "346ba003-5e4d-442b-8106-35aca50c8913";
  const html = renderToStaticMarkup(createElement(HomeProductCard, {
    product: { ...product, productId, imageUrl: "/catalog/vest.png", reviewCount: 12, isSoldOut: true },
  }));
  assert.ok(html.includes('href="/products/' + productId + '"'));
  assert.match(html, /품절/);
  assert.match(html, /후기 12/);
});
