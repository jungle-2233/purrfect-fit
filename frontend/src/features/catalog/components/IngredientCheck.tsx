"use client";

import type { PurchaseProduct } from "@/entities/product/api";
import { useMemberDog } from "../hooks/useMemberDog";
import { selectProducts, products } from "../catalog";
import { useSnackVerdicts } from "@/entities/product/useSnackVerdicts";
import { readIngredients } from "../ingredientNames";
import { petFit, pricePer100g, resultLabels } from "../petFit";
import { usedExampleIngredients } from "../productInfo";
import { tableNote } from "@/entities/product/snackVerdictText";
import { IngredientTable } from "./IngredientTable";

const toneText = { good: "text-safe", check: "text-warn", bad: "text-danger" };

/** 원료별 판정 표와 같은 종류 상품 비교표 */
export function IngredientCheck({ item, recommendedPetId }: { item: PurchaseProduct; recommendedPetId?: string }) {
  const { profile } = useMemberDog();
  const currentDog = profile.status === "ready" ? profile.dog : null;
  const dog = !recommendedPetId || currentDog?.petId === recommendedPetId ? currentDog : null;
  const others = products.filter((product) => product.category === item.category && product.productId !== item.productId);
  const compared = selectProducts([item.productId, ...others.slice(0, 2).map((product) => product.productId)]);
  const verdicts = useSnackVerdicts(dog, [...new Set([item.productId, ...compared.map((product) => product.productId)])]);
  if (profile.status !== "ready") return null;
  if (!verdicts) return <p role="status" className="text-sm">원료를 비교하는 중이에요.</p>;

  const verdict = verdicts[item.productId] ?? null;
  // 아이의 알레르기를 모르면 원료마다 "모름"으로 보여 준다.
  const judged = verdict && verdict !== "failed" && verdict.reason !== "pet_allergy_unknown" ? verdict.ingredients : [];
  const fits = dog && compared.map((product) => petFit(product, dog, verdicts));

  const lines: [string, string[]][] = [
    ["가격", compared.map((product) => product.price)],
    ["용량", compared.map((product) => product.selected)],
    ["100g당 가격", compared.map((product) => pricePer100g(product)?.toLocaleString("ko-KR").concat("원") ?? "확인 필요")],
  ];

  return (
    <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
      <IngredientTable
        rows={readIngredients(item.ingredients, item.rawIngredients)}
        verdicts={new Map(judged.map((row) => [row.rawName, row.verdict]))}
        dogName={dog?.name ?? "우리 아이"}
        note={tableNote(verdict, dog)}
      />
      {compared.length > 1 && (
        <section aria-labelledby="compare-title" className="overflow-x-auto rounded-xl border border-surface-border bg-white p-6">
          <h4 id="compare-title" className="mb-2 font-bold">{item.category} {compared.length}종 비교</h4>
          <table aria-labelledby="compare-title" className="w-full min-w-[440px] text-left text-[13px]">
            <thead>
              <tr className="align-top">
                <th scope="col" className="w-24 py-2 font-normal text-foreground-muted">항목</th>
                {compared.map((product, index) => (
                  <th key={product.productId} scope="col" className={`py-2 pr-3 ${index === 0 ? "text-safe" : ""}`}>{product.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map(([name, values]) => (
                <tr key={name} className="border-t border-surface-border">
                  <th scope="row" className="py-2 font-normal text-foreground-muted">{name}</th>
                  {values.map((value, index) => <td key={compared[index].productId} className="py-2 pr-3">{value}</td>)}
                </tr>
              ))}
              {dog && fits && (
                <>
                  <tr className="border-t border-surface-border">
                    <th scope="row" className="py-2 font-normal text-foreground-muted">알레르기</th>
                    {fits.map((fit, index) => <td key={compared[index].productId} className={`py-2 pr-3 font-bold ${toneText[fit.tone]}`}>{fit.badge}</td>)}
                  </tr>
                  <tr className="border-t border-surface-border">
                    <th scope="row" className="py-2 font-normal text-foreground-muted">비슷한 아이</th>
                    {fits.map((fit, index) => (
                      <td key={compared[index].productId} className="py-2 pr-3">
                        {fit.similar.length ? `${fit.similar.length}마리 중 ${fit.goodCount}마리 ${resultLabels(item).good}` : "후기 없음"}
                      </td>
                    ))}
                  </tr>
                </>
              )}
            </tbody>
          </table>
          {dog && <p className="mt-4 text-xs text-foreground-muted">후기는 화면 확인용 예시예요.{usedExampleIngredients(verdicts, dog) && " 일부 상품은 예시 원료로 판정했어요."}</p>}
        </section>
      )}
    </div>
  );
}
