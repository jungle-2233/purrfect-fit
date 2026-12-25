import Image from "next/image";
import { categories } from "@/entities/product/shopProducts";
import { descriptions, mainIngredients, reviewSummary } from "../productInfo";
import type { Product } from "../types";
import { FeatureCards, InfoTabs, ShippingInfo } from "./InfoParts";

const UNKNOWN = "확인 필요";

export function ProductInfo({ item }: { item: Product }) {
  const description = descriptions[item.productId];
  const edible = item.category === categories.food || item.category === categories.snack;
  const specTitle = edible ? "원료 · 용량" : "사이즈 · 소재";
  const review = reviewSummary(item.productId);
  const specs = edible
    ? [["주원료", mainIngredients(item.productId).join(", ") || UNKNOWN], ["전체 원료", UNKNOWN], [item.option, item.choices.join(" · ")]]
    : [[item.option, item.choices.join(" · ")], ["상세 치수", UNKNOWN], ["소재", UNKNOWN], ["세탁 방법", UNKNOWN]];

  return (
    <>
      <InfoTabs tabs={[["detail", "상품 상세"], ["size", specTitle], ["reviews", "후기"], ["questions", "Q&A"], ["shipping", "배송·교환·반품"]]} />
      {description && (
        <section id="detail" className="scroll-mt-32 space-y-5">
          <div className="grid overflow-hidden rounded-2xl bg-[#fbf5ef] md:grid-cols-[2fr_3fr]">
            <div className="self-center p-8 lg:p-12">
              <span className="rounded-full bg-safe-soft px-3 py-1 text-xs font-bold text-safe">예시 설명</span>
              <h2 className="my-6 text-3xl font-black leading-tight break-keep whitespace-pre-line lg:text-4xl">{description.headline}</h2>
              <p className="break-keep">{description.intro}</p>
            </div>
            <div className="relative aspect-[8/5] min-h-full bg-surface">
              <Image fill sizes="(min-width:768px) 720px, 100vw" src={item.imageUrl} alt=""
                className={item.imageFit === "contain" ? "object-contain" : "object-cover"} />
            </div>
          </div>
          <FeatureCards features={description.features} />
          <p className="text-xs text-foreground-muted">상품 설명은 화면 확인용 예시예요. 실제 상품과 다를 수 있어요.</p>
        </section>
      )}
      <section id="size" className="my-10 scroll-mt-32">
        <h2 className="mb-5 text-2xl font-bold">{specTitle}</h2>
        <dl className="rounded-xl bg-[#f5f8f5] px-6 py-2">
          {specs.map(([name, value]) => (
            <div key={name} className="flex gap-4 border-b border-surface-border py-3 last:border-0">
              <dt className="w-24 shrink-0 font-bold">{name}</dt>
              <dd className={value === UNKNOWN ? "text-foreground-muted" : ""}>{value}</dd>
            </div>
          ))}
        </dl>
        {edible && <p className="mt-3 text-sm">알레르기가 있는 아이는 먹이기 전에 포장지의 전체 원료를 꼭 확인해 주세요.</p>}
      </section>
      <section id="reviews" className="scroll-mt-32 border-t border-surface-border py-8">
        <h2 className="mb-4 text-xl font-bold">구매 후기</h2>
        {review ? <p className="rounded-xl bg-[#f5f8f5] p-6">후기 요약 (예시) · {review}</p> : <p>아직 후기가 없어요.</p>}
      </section>
      <section id="questions" className="scroll-mt-32 border-t border-surface-border py-8">
        <h2 className="mb-4 text-xl font-bold">상품 Q&A</h2>
        <p>아직 등록된 질문이 없어요.</p>
      </section>
      <ShippingInfo />
    </>
  );
}
