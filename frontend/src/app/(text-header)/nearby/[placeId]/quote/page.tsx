import { ShopLayout } from "@/components/ShopLayout";
import { QuoteScreen } from "@/features/nearby/components/QuoteScreen";

export const metadata = { title: "맞춤 견적 | 이렇개딱맞냥" };

export default async function QuotePage({ params }: { params: Promise<{ placeId: string }> }) {
  const { placeId } = await params;
  return <ShopLayout><QuoteScreen key={placeId} placeId={placeId} /></ShopLayout>;
}
