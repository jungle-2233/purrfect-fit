import Link from "next/link";
import type { ComponentType } from "react";
import { AssetImage } from "@/components/AssetImage";
import { ShopHeader } from "@/components/ShopHeader";
import type { ProductDetail, ProductSummary, PurchaseProduct } from "@/entities/product/api";
import type { Recommendation } from "@/entities/product/recommendation";
import { vestId } from "../catalog";
import { CatalogItems } from "./CatalogItems";
import { PetReviews } from "./PetReviews";
import { SizeCompare } from "./SizeCompare";
import { VestStory } from "./VestStory";

/** 옷 상세의 첫 화면. 3D 강아지는 펫 에이전트의 것이라 페이지에서 넘겨받는다. */
export type ClothesStageType = ComponentType<{ item: PurchaseProduct; recommendation?: Recommendation }>;

const SHIPPING = [
  ["배송비", "3,000원 · 50,000원 이상 무료"],
  ["출고", "평일 오후 2시 전에 주문하면 그날 보내요"],
  ["반품", "받고 7일 안에 · 단순 변심 3,000원"],
  ["교환", "왕복 6,000원"],
];

function Facts({ title, rows }: { title: string; rows: string[][] }) {
  return (
    <section>
      <h2 className="mb-5 text-[22px] font-extrabold tracking-[-0.03em]">{title}</h2>
      <dl className="space-y-3.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex gap-4">
            <dt className="w-16 shrink-0 text-[14px] leading-[1.6] text-foreground-muted">{label}</dt>
            <dd className="min-w-0 text-[15px] leading-[1.55] font-semibold break-keep">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Description({ detail }: { detail: ProductDetail }) {
  if (!detail.description?.length) return <p className="text-center text-[15px] text-foreground-muted">아직 등록된 상품 설명이 없어요.</p>;
  return (
    <section aria-label="상품 설명" className="space-y-5">
      {detail.description.map((block, index) => block.type === "text"
        ? <p key={index} className="text-[16px] leading-[1.75] whitespace-pre-line">{block.text}</p>
        : <AssetImage key={index} width={900} height={900} src={block.imageUrl}
            alt={`${detail.name} 상세 사진`} className="mx-auto h-auto max-w-full rounded-[28px]" />)}
    </section>
  );
}

export function ClothesDetail({ detail, item, related, recommendation, Stage }: {
  detail: ProductDetail;
  item: PurchaseProduct;
  related: ProductSummary[] | null;
  recommendation?: Recommendation;
  Stage: ClothesStageType;
}) {
  const vest = detail.productId === vestId;
  const care = detail.description?.find((block) => block.type === "text" && block.text.includes("세탁"));
  // 모르는 값도 칸은 남겨, 어떤 옷이든 같은 모양으로 나온다.
  const facts = [
    ["브랜드", detail.brand],
    ["소재", detail.rawMaterials || "—"],
    ["신축성", detail.isStretchy === null ? "—" : detail.isStretchy ? "있어요" : "없어요"],
    ["세탁", care?.type === "text" ? care.text : "—"],
  ];

  return (
    <div className="flex-1 bg-white text-foreground">
      <ShopHeader isText />
      <main>
        <Stage item={item} recommendation={recommendation} />
        {/* 콩이 무대 위로 흰 종이가 올라온 모양 */}
        <div className="relative -mt-8 rounded-t-[32px] bg-white md:-mt-12 md:rounded-t-[48px]">
          <div className="mx-auto max-w-[1040px] space-y-16 px-5 py-14 md:space-y-[88px] md:py-[88px]">
            <SizeCompare item={item} />
            {vest ? <VestStory /> : <Description detail={detail} />}
            <div className="grid gap-12 border-t border-surface-border pt-12 md:grid-cols-2">
              <Facts title="상품 정보" rows={facts} />
              <Facts title="배송과 반품" rows={SHIPPING} />
            </div>
            {/* 초록은 "맞음"에만 쓰므로 후기의 강조색은 갈색으로 바꾼다. */}
            <div className="[--review-panel:var(--surface-muted)] [--review-track:white] [--safe-soft:var(--surface-muted)] [--safe:var(--brand)]">
              <PetReviews item={item} />
              <section className="border-t border-surface-border pt-8">
                <h2 className="mb-4 text-xl font-bold">상품 Q&A</h2>
                <p>아직 등록된 질문이 없어요.</p>
              </section>
            </div>
            <section>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[26px] font-extrabold tracking-[-0.03em]">함께 보기 좋은 상품</h2>
                <Link href={`/products/${detail.productId}/alternatives`} prefetch={false}
                  className="inline-flex min-h-11 items-center rounded-full bg-brand-soft px-5 text-[14px] font-bold text-brand hover:bg-brand hover:text-white">비슷한 상품 비교하기</Link>
              </div>
              {related === null ? <p className="mt-5">연관 상품을 불러오지 못했어요.</p>
                : related.length ? <CatalogItems items={related} /> : <p className="mt-5">현재 구매 가능한 연관 상품이 없어요.</p>}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
