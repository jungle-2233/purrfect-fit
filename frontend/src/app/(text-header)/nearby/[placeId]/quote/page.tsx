import { ShopLayout } from "@/components/ShopLayout";
import { QuoteScreen } from "@/features/nearby/components/QuoteScreen";
import { readQuotePrefill } from "@/lib/quotePrefill";

export const metadata = { title: "맞춤 견적 | 이렇개딱맞냥" };

export default async function QuotePage({ params, searchParams }: PageProps<"/nearby/[placeId]/quote">) {
  const [{ placeId }, query] = await Promise.all([params, searchParams]);
  const preferHotel = query.service === "hotel";
  const prefill = readQuotePrefill(query);
  return <ShopLayout><QuoteScreen key={`${placeId}:${preferHotel}:${JSON.stringify(prefill)}`}
    placeId={placeId} preferHotel={preferHotel} prefill={prefill} /></ShopLayout>;
}
