"use client";

import type { PurchaseProduct } from "@/entities/product/api";
import { useMemberDog } from "../hooks/useMemberDog";
import { useComparisonProducts } from "../hooks/useComparisonProducts";
import { comparisonColumns } from "../ingredientComparison";
import { useSnackVerdicts } from "@/entities/product/useSnackVerdicts";
import { readIngredients } from "../ingredientNames";
import { petFit, resultLabels } from "../petFit";
import { usedExampleIngredients } from "../productInfo";
import { tableNote } from "@/entities/product/snackVerdictText";
import { IngredientTable } from "./IngredientTable";

const toneText = { good: "text-safe", check: "text-warn", bad: "text-danger" };

/** 원료별 판정 표와 같은 종류 상품 비교표 */
export function IngredientCheck({ item, recommendedPetId }: { item: PurchaseProduct; recommendedPetId?: string }) {
  const { profile } = useMemberDog();
  const currentDog = profile.status === "ready" ? profile.dog : null;
  const dog = !recommendedPetId || currentDog?.petId === recommendedPetId ? currentDog : null;
  const others = useComparisonProducts(item);
  const current = useSnackVerdicts(dog, [item.productId]);
  const additional = useSnackVerdicts(dog, others.map(product => product.productId));
  if (profile.status !== "ready") return null;
  if (!current) return <p role="status" className="text-sm">원료를 비교하는 중이에요.</p>;

  const verdicts = { ...current, ...additional };
  const verdict = verdicts[item.productId] ?? null;
  // 아이의 알레르기를 모르면 원료마다 "모름"으로 보여 준다.
  const judged = verdict && verdict !== "failed" && verdict.reason !== "pet_allergy_unknown" ? verdict.ingredients : [];
  const columns = comparisonColumns(item, others);
  const fits = dog && columns.map(({ product }) => petFit(product, dog, verdicts));
  const lines: [string, string[]][] = [
    ["가격", columns.map(column => column.price)],
    ["용량", columns.map(column => column.weight)],
    ["100g당 가격", columns.map(column => column.per100g)],
  ];

  return (
    <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
      <IngredientTable
        rows={readIngredients(item.ingredients, item.rawIngredients)}
        verdicts={new Map(judged.map((row) => [row.rawName, row.verdict]))}
        dogName={dog?.name ?? "우리 아이"}
        note={tableNote(verdict, dog)}
      />
      {additional && columns.length > 1 && (
        <section aria-labelledby="compare-title" className="overflow-x-auto rounded-xl border border-surface-border bg-white p-6">
          <h4 id="compare-title" className="mb-2 font-bold">{item.category} {columns.length}종 비교</h4>
          <table aria-labelledby="compare-title" className="w-full min-w-[440px] text-left text-[13px]">
            <thead>
              <tr className="align-top">
                <th scope="col" className="w-24 py-2 font-normal text-foreground-muted">항목</th>
                {columns.map(({ product }, index) => (
                  <th key={product.productId} scope="col" className={`py-2 pr-3 ${index === 0 ? "text-safe" : ""}`}>{product.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map(([name, values]) => (
                <tr key={name} className="border-t border-surface-border">
                  <th scope="row" className="py-2 font-normal text-foreground-muted">{name}</th>
                  {values.map((value, index) => <td key={columns[index].product.productId} className="py-2 pr-3">{value}</td>)}
                </tr>
              ))}
              {dog && fits && (
                <>
                  <tr className="border-t border-surface-border">
                    <th scope="row" className="py-2 font-normal text-foreground-muted">알레르기</th>
                    {fits.map((fit, index) => <td key={columns[index].product.productId} className={`py-2 pr-3 font-bold ${toneText[fit.tone]}`}>{fit.badge}</td>)}
                  </tr>
                  <tr className="border-t border-surface-border">
                    <th scope="row" className="py-2 font-normal text-foreground-muted">비슷한 아이</th>
                    {fits.map((fit, index) => (
                      <td key={columns[index].product.productId} className="py-2 pr-3">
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
