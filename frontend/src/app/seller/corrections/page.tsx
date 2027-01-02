import { CorrectionsPage } from "@/features/seller/components/corrections/CorrectionsPage";

export default async function CorrectionsRoute({ searchParams }: { searchParams: Promise<{ product?: string | string[] }> }) {
  const { product } = await searchParams;
  const productId = typeof product === "string" ? product : undefined;
  return <CorrectionsPage key={productId} productId={productId} />;
}
