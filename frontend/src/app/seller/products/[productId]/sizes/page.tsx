import { SizeReviewPage } from "@/features/seller/components/products/SizeReviewPage";

export default async function SizeReviewRoute({ params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params;
  return <SizeReviewPage productId={productId} />;
}
