import { tagLabels } from "@/entities/product/tags";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShopHeader } from "@/components/ShopHeader";
import { ApiError } from "@/lib/apiClient";
import { getProduct, purchaseProduct } from "@/entities/product/api";
import type { Recommendation } from "@/entities/product/recommendation";
import { isEdible } from "../petFit";
import { reviewSummary } from "../productInfo";
import { AskPetLabel } from "./AskPetLabel";
import { ClothesDetail, type ClothesStageType } from "./ClothesDetail";
import { CategoryNav } from "./CategoryNav";
import { PetFitCards } from "./PetFitCards";
import { CatalogItems } from "./CatalogItems";
import { relatedItems } from "../comparisonCatalog";
import { ProductSpecs } from "./ProductSpecs";
import { ProductOptions } from "./ProductOptions";
import { RecommendedProductOptions } from "./RecommendedProductOptions";
import { SizeVerdictCard } from "./SizeVerdictCard";

export async function ProductDetail({ productId, recommendation, ClothesStage }: {
  productId: string;
  recommendation?: Recommendation;
  ClothesStage: ClothesStageType;
}) {
  const detail = await getProduct(productId).catch(error => {
    if (error instanceof ApiError && [404, 422].includes(error.status)) notFound();
    throw error;
  });
  const item = purchaseProduct(detail);
  const related = await relatedItems(detail).catch(() => null);
  if (detail.category === "clothes") {
    return <ClothesDetail detail={detail} item={item} related={related} recommendation={recommendation} Stage={ClothesStage} />;
  }
  const review = reviewSummary(productId);
  const edible = isEdible(item);
  const recommendedFoodPetId = edible ? recommendation?.petId : undefined;
  const fitCards = <PetFitCards item={item} recommendedPetId={recommendedFoodPetId} />;

  return (
    <div className="min-h-screen bg-white text-[#18231d]">
      <ShopHeader />
      <CategoryNav active={item.category} />
      <main className="mx-auto max-w-[1440px] px-5 pb-20 xl:px-[120px]">
        <div className="my-5 flex flex-wrap items-center gap-3 rounded-xl bg-[#f4f8f5] p-3 text-xs font-bold text-safe">
          <Link href="/" className="ml-auto rounded-full bg-white px-4 py-2">‹ 홈으로</Link>
        </div>
        <p className="mb-3 text-xs text-foreground-muted"><Link href="/">홈</Link> / {item.category} / {item.brand}</p>
        <div className="grid items-start gap-8 md:grid-cols-2">
          <div className="min-w-0">
            <div className="relative aspect-[586/459] overflow-hidden rounded-2xl bg-surface">
              <Image unoptimized src={item.imageUrl} alt={item.name} fill priority sizes="(min-width:768px) 586px, 100vw"
                className={item.imageFit === "contain" ? "object-contain" : "object-cover"} />
            </div>
          </div>
          <section>
            <p className="text-sm font-bold text-safe">{item.category} · {item.brand}</p>
            <h1 className="mt-2 text-3xl font-black lg:text-4xl">{item.name}</h1>
            <p className="mt-3 border-b border-surface-border pb-5 text-2xl font-bold">{item.price}</p>
            <div className="mt-5 space-y-3">
              <p className="text-sm text-safe">{tagLabels(item.tags).join(" · ")}</p>
              {review && <p>예시 후기 요약 · {review}</p>}
            </div>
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
