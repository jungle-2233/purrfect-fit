import { ShopLayout } from "@/components/ShopLayout";
import { QuoteScreen } from "@/features/nearby/components/QuoteScreen";

export const metadata = { title: "맞춤 견적 | 이렇개딱맞냥" };

export default async function QuotePage({ params, searchParams }: PageProps<"/nearby/[placeId]/quote">) {
  const [{ placeId }, { service }] = await Promise.all([params, searchParams]);
  const preferHotel = service === "hotel";
  return <ShopLayout><QuoteScreen key={`${placeId}:${preferHotel}`} placeId={placeId} preferHotel={preferHotel} /></ShopLayout>;
}
