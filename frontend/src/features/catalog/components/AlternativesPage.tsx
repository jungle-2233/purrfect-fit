import Link from "next/link";
import { notFound } from "next/navigation";
import { ShopHeader } from "@/components/ShopHeader";
import { products } from "../catalog";
import { AlternativeCompare } from "./AlternativeCompare";
import { CategoryNav } from "./CategoryNav";

export function AlternativesPage({ productId }: { productId: string }) {
  const item = products.find((product) => product.productId === productId);
  if (!item) notFound();

  return (
    <div className="min-h-screen bg-white text-[#18231d]">
      <ShopHeader />
      <CategoryNav active={item.category} />
      <main className="mx-auto max-w-[1080px] px-5 pt-6 pb-24">
        <p className="mb-3 text-xs text-foreground-muted">
          <Link href="/my-page">마이페이지</Link> / <Link href="/my-page/frequent">자주 구매</Link> / 대체 상품 비교
        </p>
        <h1 className="text-2xl font-black lg:text-3xl">{item.soldOut ? "품절된 상품 대신 살 수 있어요" : "비슷한 상품과 비교해요"}</h1>
        <AlternativeCompare item={item} />
      </main>
    </div>
  );
}
