import { tagLabels } from "@/entities/product/tags";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShopHeader } from "@/components/ShopHeader";
import { ApiError } from "@/lib/apiClient";
import { getProduct, purchaseProduct } from "@/entities/product/api";
import { vestId } from "../catalog";
import { isEdible } from "../petFit";
import { reviewSummary } from "../productInfo";
import { AskPetLabel } from "./AskPetLabel";
import { CategoryNav } from "./CategoryNav";
import { PetFitCards } from "./PetFitCards";
import { CatalogItems } from "./CatalogItems";
import { relatedItems } from "../comparisonCatalog";
import { ProductSpecs } from "./ProductSpecs";
import { ProductOptions } from "./ProductOptions";
import { RecommendedProductOptions } from "./RecommendedProductOptions";
import { SizeVerdictCard } from "./SizeVerdictCard";
import { VestGallery } from "./VestGallery";

export async function ProductDetail({ productId, recommendation }: {
  productId: string;
  recommendation?: { petId: string; sizeId?: string; needsCheck?: boolean; checkAction?: string };
}) {
  const detail = await getProduct(productId).catch(error => {
    if (error instanceof ApiError && [404, 422].includes(error.status)) notFound();
    throw error;
  });
  const item = purchaseProduct(detail);
  const related = await relatedItems(detail).catch(() => null);
  const vest = productId === vestId;
  const review = reviewSummary(productId);
  const edible = isEdible(item);
  const recommendedFoodPetId = edible ? recommendation?.petId : undefined;
  const fitCards = !vest && <PetFitCards item={item} recommendedPetId={recommendedFoodPetId} />;

  return (
    <div className="min-h-screen bg-white text-[#18231d]">
      <ShopHeader />
      <CategoryNav active={item.category} />
      <main className="mx-auto max-w-[1440px] px-5 pb-20 xl:px-[120px]">
        <div className="my-5 flex flex-wrap items-center gap-3 rounded-xl bg-[#f4f8f5] p-3 text-xs font-bold text-safe">
          {vest && <>
            <span>눈길 여행 준비물</span>
            <span className="rounded-full bg-safe px-4 py-2 text-white">조끼형 패딩</span>
            <Link href="/products?category=간식" className="rounded-full bg-white px-4 py-2">여행용 간식</Link>
            <Link href="/products?q=신발" className="rounded-full bg-white px-4 py-2">눈길용 신발</Link>
          </>}
          <Link href="/" className="ml-auto rounded-full bg-white px-4 py-2">‹ 홈으로</Link>
        </div>
        <p className="mb-3 text-xs text-foreground-muted"><Link href="/">홈</Link> / {item.category} / {vest ? "방한복" : item.brand}</p>
        <div className="grid items-start gap-8 md:grid-cols-2">
          <div className="min-w-0">
            {vest ? <VestGallery /> : (
              <div className="relative aspect-[586/459] overflow-hidden rounded-2xl bg-surface">
                <Image unoptimized src={item.imageUrl} alt={item.name} fill priority sizes="(min-width:768px) 586px, 100vw"
                  className={item.imageFit === "contain" ? "object-contain" : "object-cover"} />
              </div>
            )}
            {detail.category === "clothes" && detail.sizes.length > 0 && (
              <Link href={{ pathname: "/pet-agent", query: { wear: detail.productId } }}
                className="mt-4 flex min-h-12 items-center justify-center gap-2 rounded-xl border border-brand bg-brand-soft px-4 font-bold text-brand transition-colors hover:bg-brand hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                  <path d="M8 3a4 4 0 0 0 8 0l6 3-2 5-3-1v11H7V10l-3 1-2-5z" />
                </svg>
                우리 아이에게 입혀보기
              </Link>
            )}
          </div>
          <section>
            <p className="text-sm font-bold text-safe">{item.category} · {vest ? "방한복" : item.brand}</p>
            <h1 className="mt-2 text-3xl font-black lg:text-4xl">{item.name}</h1>
            <p className="mt-3 border-b border-surface-border pb-5 text-2xl font-bold">{item.price}</p>
            {!vest && <div className="mt-5 space-y-3">
              <p className="text-sm text-safe">{tagLabels(item.tags).join(" · ")}</p>
              {review && <p>예시 후기 요약 · {review}</p>}
            </div>}
            {recommendation && !edible && (recommendation.sizeId || recommendation.needsCheck) ? (
              <RecommendedProductOptions item={item} {...recommendation}>
                {fitCards}
              </RecommendedProductOptions>
            ) : (
              <ProductOptions item={item}>
                {item.option === "사이즈" && <SizeVerdictCard item={item} />}
                {fitCards}
              </ProductOptions>
            )}
          </section>
        </div>
        <Link href={"/products/" + item.productId + "/alternatives"} prefetch={false}
          className="my-5 inline-block font-bold text-safe underline">같은 종류의 대체 상품 비교하기</Link>
        <ProductSpecs detail={detail} item={item} recommendedPetId={recommendedFoodPetId} />
        <section className="mt-10 border-t border-surface-border pt-8">
          <h2 className="mb-5 text-xl font-black">함께 보기 좋은 상품</h2>
          {related === null ? <p>연관 상품을 불러오지 못했어요.</p>
            : related.length ? <CatalogItems items={related} /> : <p>현재 구매 가능한 연관 상품이 없어요.</p>}
        </section>
      </main>
      <Link href="/pet-agent" className="fixed right-5 bottom-5 flex items-center gap-2 rounded-full bg-safe p-2 pr-4 text-sm font-bold text-white shadow-lg">
        <Image src="/figma-1223/kong-avatar.png" width={32} height={32} alt="" className="rounded-full" />
        <AskPetLabel />
      </Link>
    </div>
  );
}
