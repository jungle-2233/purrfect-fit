import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShopHeader } from "@/components/ShopHeader";
import { products, related, selectProducts, vestId } from "../catalog";
import { reviewSummary } from "../productInfo";
import { AskPetLabel } from "./AskPetLabel";
import { CategoryNav } from "./CategoryNav";
import { PetFitCards } from "./PetFitCards";
import { ProductGrid } from "./ProductGrid";
import { ProductInfo } from "./ProductInfo";
import { ProductOptions } from "./ProductOptions";
import { VestGallery } from "./VestGallery";
import { VestInfo } from "./VestInfo";

export function ProductDetail({ productId }: { productId: string }) {
  const item = products.find(product => product.productId === productId);
  if (!item) notFound();
  const vest = productId === vestId;
  const review = reviewSummary(productId);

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
            <Link href="/products/prod-snow-shoes" className="rounded-full bg-white px-4 py-2">눈길용 신발</Link>
          </>}
          <Link href="/" className="ml-auto rounded-full bg-white px-4 py-2">‹ 홈으로</Link>
        </div>
        <p className="mb-3 text-xs text-foreground-muted"><Link href="/">홈</Link> / {item.category} / {vest ? "방한복" : item.brand}</p>
        <div className="grid items-start gap-8 md:grid-cols-2">
          {vest ? <VestGallery /> : (
            <div className="relative aspect-[586/459] overflow-hidden rounded-2xl bg-surface">
              <Image src={item.imageUrl} alt={item.name} fill priority sizes="(min-width:768px) 586px, 100vw"
                className={item.imageFit === "contain" ? "object-contain" : "object-cover"} />
            </div>
          )}
          <section>
            <p className="text-sm font-bold text-safe">{item.category} · {vest ? "방한복" : item.brand}</p>
            <h1 className="mt-2 text-3xl font-black lg:text-4xl">{item.name}</h1>
            <p className="mt-3 border-b border-surface-border pb-5 text-2xl font-bold">{item.price}</p>
            {!vest && <div className="mt-5 space-y-3">
              <p className="text-sm text-safe">{item.tags.join(" · ")}</p>
              {review && <p>후기 요약 · {review}</p>}
            </div>}
            <ProductOptions item={item} vest={vest}>
              {!vest && <PetFitCards item={item} />}
            </ProductOptions>
          </section>
        </div>
        {vest ? <VestInfo item={item} /> : <ProductInfo item={item} />}
        <section className="mt-10 border-t border-surface-border pt-8">
          <h2 className="mb-5 text-xl font-black">함께 보기 좋은 상품</h2>
          <ProductGrid items={selectProducts(related.filter(id => id !== productId))} />
        </section>
      </main>
      <Link href="/pet-agent" className="fixed right-5 bottom-5 flex items-center gap-2 rounded-full bg-safe p-2 pr-4 text-sm font-bold text-white shadow-lg">
        <Image src="/figma-1223/kong-avatar.png" width={32} height={32} alt="" className="rounded-full" />
        <AskPetLabel />
      </Link>
    </div>
  );
}
