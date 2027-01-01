import { ShopLayout } from "@/components/ShopLayout";
import { PlaceReviews } from "@/features/place-reviews/components/PlaceReviews";
import { PlaceDetail } from "@/features/nearby/components/PlaceDetail";

export const metadata = { title: "업체 상세 | 이렇개딱맞냥" };

export default async function DetailPage({ params }: { params: Promise<{ placeId: string }> }) {
  const { placeId } = await params;
  return <ShopLayout><PlaceDetail key={placeId} placeId={placeId}>
    <PlaceReviews placeId={placeId} />
  </PlaceDetail></ShopLayout>;
}
