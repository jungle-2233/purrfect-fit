import { ProductDetail } from "@/features/catalog/components/ProductDetail";

export default async function Page({ params }: {params: Promise<{productId: string}>}) {
  const { productId } = await params;
  return <ProductDetail key={productId} productId={productId} />;
}
