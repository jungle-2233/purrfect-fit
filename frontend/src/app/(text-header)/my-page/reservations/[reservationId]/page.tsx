import { MyPlaceReviews } from "@/features/place-reviews/components/MyPlaceReviews";
import { ReservationDetail } from "@/features/my-page/components/ReservationDetail";
import { VisitRecordCard } from "@/features/my-page/components/VisitRecordCard";

export const metadata = { title: "예약 상세 | 이렇개딱맞냥" };

export default async function ReservationPage({ params }: { params: Promise<{ reservationId: string }> }) {
  const { reservationId } = await params;
  return <ReservationDetail key={reservationId} reservationId={reservationId}>
    <VisitRecordCard reservationId={reservationId} />
    <MyPlaceReviews reservationId={reservationId} />
  </ReservationDetail>;
}
