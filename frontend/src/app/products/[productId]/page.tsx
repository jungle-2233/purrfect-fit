import { ProductDetail } from "@/features/catalog/components/ProductDetail";

export default async function Page({ params, searchParams }: {
  params: Promise<{ productId: string }>;
  searchParams: Promise<{ petId?: string | string[]; sizeId?: string | string[] }>;
}) {
  const { productId } = await params;
  const { petId, sizeId } = await searchParams;
  const recommendation = typeof petId === "string" && typeof sizeId === "string"
    ? { petId, sizeId }
    : undefined;

  return <ProductDetail key={JSON.stringify([productId, recommendation])}
    productId={productId} recommendation={recommendation} />;
}
