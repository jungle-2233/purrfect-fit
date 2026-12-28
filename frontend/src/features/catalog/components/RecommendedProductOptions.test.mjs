import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const dependencies = {
  "../hooks/useMemberDog": `
    export const useMemberDog = () => ({ profile: { status: "ready", dog: { petId: "kong" } } });
  `,
  "@/entities/product/useSizeVerdict": `
    export const useSizeVerdict = () => ({
      status: "ready",
      verdict: { sizes: [{ sizeId: "M", verdict: "fit" }] },
    });
  `,
  "./ProductOptions": `
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export const ProductOptions = ({ initialSizeId, children }) =>
      createElement("div", { "data-initial-size": initialSizeId ?? "none" }, children);
  `,
  "./SizeVerdictCard": `
    export const SizeVerdictContent = () => null;
    export const useMeasureSaveFocus = () => ({});
  `,
};

registerHooks({
  resolve(specifier, context, next) {
    const stub = context.parentURL?.endsWith("/RecommendedProductOptions.tsx") && dependencies[specifier];
    return stub ? { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
      : next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith("/RecommendedProductOptions.tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext,
      },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { RecommendedProductOptions } = await import("./RecommendedProductOptions.tsx");
const item = {
  productId: "coat", option: "사이즈", soldOut: false,
  options: [{ sizeId: "S", stock: 2 }, { sizeId: "M", stock: 2 }],
};
const render = (props) => renderToStaticMarkup(createElement(RecommendedProductOptions, {
  item, petId: "kong", ...props,
}));

test("추천 사이즈 없는 확인 필요 진입은 첫 재고 옵션을 선택하지 않는다", () => {
  const html = render({ needsCheck: true, checkAction: "등 길이를 확인해 주세요." });
  assert.match(html, /data-initial-size="none"/);
  assert.match(html, /등 길이를 확인해 주세요/);
});

test("M이 맞아도 착용 방식을 확인해야 하면 선택하지 않고 이유를 표시한다", () => {
  const html = render({ sizeId: "M", needsCheck: true, checkAction: "다리를 끼우는 방식인지 확인이 필요해요." });
  assert.match(html, /data-initial-size="none"/);
  assert.match(html, /다리를 끼우는 방식인지 확인이 필요해요/);
});

test("구매 가능 추천에서만 같은 반려견의 맞는 재고 옵션을 선택한다", () => {
  assert.match(render({ sizeId: "M" }), /data-initial-size="M"/);
  assert.match(render({ sizeId: "M", petId: "bori" }), /data-initial-size="none"/);
  assert.match(render({ sizeId: "M", item: { ...item, options: [{ sizeId: "M", stock: 0 }] } }),
    /data-initial-size="none"/);
});
