import { ProductDetail } from "@/features/catalog/components/ProductDetail";
import { ClothesStage } from "@/features/pet-agent/components/ClothesStage";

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
