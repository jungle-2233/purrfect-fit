import { notFound } from "next/navigation";
import { connection } from "next/server";
import { places, storageKey, url, type Kind } from "@/features/place-reviews/samples";
import { PlaceArt } from "@/features/place-reviews/components/PlaceArt";
import { ReservationPreview } from "@/features/reservation-preview/components/ReservationPreview";

function venue(kind: Kind) {
  return { ...places[kind], key: storageKey(kind), write: url(kind, "write") };
}

export default async function Page() {
  await connection();
  if (process.env.NODE_ENV !== "development" && process.env.PLACE_REVIEW_PREVIEW !== "1") notFound();
  return <ReservationPreview venues={{ grooming: venue("grooming"), hotel: venue("hotel") }}
    pictures={{ grooming: <PlaceArt hotel={false}/>, hotel: <PlaceArt hotel/> }}
    mine={url("grooming","mine")} />;
}
