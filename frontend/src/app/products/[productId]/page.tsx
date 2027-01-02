import type { Metadata } from "next";
import { getProduct } from "@/entities/product/api";
import { ProductDetail } from "@/features/catalog/components/ProductDetail";
import { ClothesStage } from "@/features/pet-agent/components/ClothesStage";
import { ApiError } from "@/lib/apiClient";

export async function generateMetadata({ params }: PageProps<"/products/[productId]">): Promise<Metadata> {
  const { productId } = await params;
  try {
    const product = await getProduct(productId);
    return { title: `${product.name?.trim() || "상품 상세"} | 이렇개딱맞냥` };
  } catch (error) {
    const missing = error instanceof ApiError && [404, 422].includes(error.status);
    return { title: `${missing ? "상품을 찾을 수 없어요" : "상품 상세"} | 이렇개딱맞냥` };
  }
}

export default async function Page({ params, searchParams }: {
  params: Promise<{ productId: string }>;
  searchParams: Promise<{ petId?: string | string[]; sizeId?: string | string[];
    check?: string | string[]; checkAction?: string | string[] }>;
}) {
  const { productId } = await params;
  const { petId, sizeId, check, checkAction } = await searchParams;
  const needsCheck = check === "1";
  const recommendation = typeof petId === "string" && petId
    ? {
      petId,
      sizeId: typeof sizeId === "string" ? sizeId : undefined,
      needsCheck,
      checkAction: needsCheck && typeof checkAction === "string" ? checkAction.trim().slice(0, 250) : undefined,
    }
    : undefined;

  return <ProductDetail key={JSON.stringify([productId, recommendation])}
    productId={productId} recommendation={recommendation} ClothesStage={ClothesStage} />;
}
