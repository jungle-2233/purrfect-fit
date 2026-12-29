import Link from "next/link";
import { notFound } from "next/navigation";
import { ShopHeader } from "@/components/ShopHeader";
import { getProduct } from "@/entities/product/api";
import { ApiError } from "@/lib/apiClient";
import { comparisonProduct, loadCandidates } from "../comparisonCatalog";
import { AlternativeCompare } from "./AlternativeCompare";
import { CategoryNav } from "./CategoryNav";

export async function AlternativesPage({ productId }: { productId: string }) {
  const detail = await getProduct(productId).catch(error => {
    if (error instanceof ApiError && [404, 422].includes(error.status)) notFound();
    return null;
  });
  const item = detail && comparisonProduct(detail);
  const others = detail && await loadCandidates(detail).catch(() => null);

  return (
    <div className="min-h-screen bg-white text-[#18231d]">
      <ShopHeader />
      <CategoryNav active={item?.category} />
      <main className="mx-auto max-w-[1080px] px-5 pt-6 pb-24">
        <p className="mb-3 text-xs text-foreground-muted">
          <Link href="/my-page">마이페이지</Link> / <Link href="/my-page/frequent">자주 구매</Link> / 대체 상품 비교
        </p>
        {item && others ? <>
          <h1 className="text-2xl font-black lg:text-3xl">{item.soldOut ? "품절된 상품 대신 살 수 있어요" : "비슷한 상품과 비교해요"}</h1>
          <AlternativeCompare item={item} others={others} />
        </> : <p role="alert">상품 비교 정보를 불러오지 못했어요.{" "}
          <a className="underline" href={"/products/" + encodeURIComponent(productId) + "/alternatives"}>다시 시도</a>
        </p>}
      </main>
    </div>
  );
}
