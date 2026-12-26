import Image from "next/image";
import type { ProductDetail, PurchaseProduct } from "@/entities/product/api";
import { InfoTabs, ShippingInfo } from "./InfoParts";
import { EXAMPLE_INGREDIENTS } from "../exampleIngredients";
import { mainIngredients } from "../productInfo";
import { IngredientCheck } from "./IngredientCheck";
import { PetReviews } from "./PetReviews";
import { exampleReviews } from "../exampleReviews";

function cm(min: number | null, max: number | null) {
  if (max === null) return "—";
  return min === null ? max : `${min}~${max}`;
}

export function ProductSpecs({ detail, item }: { detail: ProductDetail; item: PurchaseProduct }) {
  const edible = ["food", "snack", "health"].includes(detail.category);
  const example = edible && EXAMPLE_INGREDIENTS[item.productId];
  const reviews = exampleReviews(item.productId).length > 0;
  const tabs = [["detail", "상품 상세"], ["size", "상품 정보"]];
  if (reviews) tabs.push(["reviews", "맞춤 후기"]);
  tabs.push(["questions", "Q&A"], ["shipping", "배송·교환·반품"]);
  return <>
    <InfoTabs tabs={tabs} />
    <section id="detail" className="scroll-mt-32 space-y-5">
      <h2 className="text-2xl font-bold">상품 상세</h2>
      {detail.description?.length ? detail.description.map((block, index) =>
        block.type === "text"
          ? <p key={index} className="whitespace-pre-line leading-7">{block.text}</p>
          : <Image key={index} unoptimized width={900} height={900} src={block.imageUrl}
              alt={item.name + " 상세 사진"} className="mx-auto h-auto max-w-full" />
      ) : <p>등록된 상세 설명이 없어요.</p>}
    </section>
    <section id="size" className="my-10 scroll-mt-32 space-y-4">
      <h2 className="text-2xl font-bold">상품 정보</h2>
      {!!detail.sizes.length && <div className="overflow-x-auto">
        <table className="w-full min-w-lg text-center text-sm">
          <caption className="pb-3 text-left">
            {detail.sizeMeasureType === "body" ? "권장 몸 치수" : detail.sizeMeasureType === "garment" ? "옷 실측" : "치수표"} (cm)
          </caption>
          <thead className="bg-surface"><tr>{["사이즈", "목둘레", "가슴둘레", "등길이", "소매", "너비"].map(h =>
            <th key={h} className="p-3">{h}</th>)}</tr></thead>
          <tbody>{detail.sizes.map(s => <tr key={s.sizeId} className="border-b border-surface-border">
            <th className="p-3">{s.sizeLabel}</th>
            <td>{cm(s.neckMinCm, s.neckCm)}</td><td>{cm(s.chestMinCm, s.chestCm)}</td>
            <td>{cm(s.backMinCm, s.backCm)}</td><td>{s.sleeveCm ?? "—"}</td><td>{s.widthCm ?? "—"}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      <p>옵션 · {item.choices.join(" / ") || "없음"}</p>
      {detail.isStretchy !== null && <p>신축성 · {detail.isStretchy ? "있음" : "없음"}</p>}
      {detail.rawMaterials && <p>소재 · {detail.rawMaterials}</p>}
      {detail.rawIngredients && detail.rawIngredients !== example && <p>전체 원료 · {detail.rawIngredients}</p>}
      {example && <div className="space-y-3">
        <h3 className="font-bold">알레르기 판정 근거 및 비교 (예시 데이터)</h3>
        <p>주원료 (예시) · {mainIngredients(item.productId).join(", ") || "확인 필요"}</p>
        <p>전체 원료 (예시) · {example}</p>
        <IngredientCheck item={item} />
      </div>}
      {edible && <p>{example && "예시 판정은 실제 상품과 다를 수 있어요. "} 급여 전 포장지의 전체 원료를 확인해 주세요.</p>}
    </section>
    {reviews && <PetReviews item={item} />}
    <section id="questions" className="scroll-mt-32 border-t border-surface-border py-8">
      <h2 className="mb-4 text-xl font-bold">상품 Q&A</h2>
      <p>아직 등록된 질문이 없어요.</p>
    </section>
    <ShippingInfo />
  </>;
}
