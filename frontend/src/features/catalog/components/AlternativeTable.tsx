import { AssetImage as Image } from "@/components/AssetImage";
import type { ReactNode } from "react";
import { ingredientPreview, type Alternative } from "../alternatives";
import { isEdible, pricePer100g, resultLabels } from "../petFit";

import type { ComparisonProduct as Product } from "../alternatives";

const toneText = { good: "text-safe", check: "text-warn", bad: "text-danger" };
const UNKNOWN = <span className="text-foreground-muted">확인 필요</span>;
// 원래 사던 상품 칸은 바탕색을 깔아 대체 상품과 구분한다.
const columnTone = (index: number) => (index === 0 ? "bg-surface" : "");

/** 더 알고 싶은 사람만 펼쳐 보는 비교표. 첫 칸이 원래 사던 상품이다. */
export function AlternativeTable({ item, columns }: { item: Product; columns: Alternative[] }) {
  const edible = isEdible(item);
  const lines: [string, (column: Alternative) => ReactNode][] = [
    ["가격", ({ item: { price } }) => <b className="text-base">{price}</b>],
    [item.option === "사이즈" ? "사이즈" : "용량", ({ item: { choices } }) => choices.join(" · ")],
  ];
  if (edible) {
    lines.push(
      ["100g당 가격", ({ item: product }) => pricePer100g(product)?.toLocaleString("ko-KR").concat("원") ?? UNKNOWN],
      ["원료", ({ item }) => ingredientPreview(item.mainNames) || UNKNOWN],
    );
    if (columns[0].fit) lines.push(["알레르기", ({ fit }) => fit && <b className={toneText[fit.tone]}>{fit.badge}</b>]);
  }
  // 모든 상품에 후기가 없으면 "후기 없음"만 늘어서지 않게 줄을 뺀다.
  if (columns.some(({ fit }) => fit?.similarCount)) {
    lines.push(["비슷한 아이", ({ item: product, fit }) => fit?.similarCount ? `${fit.similarCount}마리 중 ${fit.goodCount}마리 ${resultLabels(product).good}` : "후기 없음"]);
  }

  return (
    <details className="group overflow-hidden rounded-2xl border border-surface-border">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-surface-muted px-5 py-4 font-bold [&::-webkit-details-marker]:hidden">
        표로 자세히 비교하기
        <span className="text-sm group-open:hidden">펼치기 <span aria-hidden="true">▼</span></span>
        <span className="hidden text-sm group-open:inline">접기 <span aria-hidden="true">▲</span></span>
      </summary>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] table-fixed text-center text-[15px]">
          <caption className="sr-only">{item.name} 대체 상품 비교</caption>
          <thead>
            <tr className="align-top">
              <th scope="col" className="w-[18%] px-5 py-4 text-left"><span className="sr-only">비교 항목</span></th>
              {columns.map(({ item: product }, index) => (
                <th key={product.productId} scope="col" className={`px-3 py-4 ${columnTone(index)}`}>
                  <Image src={product.imageUrl} alt="" width={64} height={64} className={`mx-auto mb-2 size-16 rounded-lg bg-[#f7f6f5] ${product.imageFit === "contain" ? "object-contain" : "object-cover"}`} />
                  {product.name}
                  {index === 0 && <span className={`mt-1 block text-xs ${product.soldOut ? "text-danger" : "text-foreground-muted"}`}>{product.soldOut ? "품절" : "지금 보는 상품"}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map(([name, cell]) => (
              <tr key={name} className="border-t border-surface-border">
                <th scope="row" className="px-5 py-4 text-left font-bold">{name}</th>
                {columns.map((column, index) => <td key={column.item.productId} className={`px-3 py-4 ${columnTone(index)}`}>{cell(column)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
