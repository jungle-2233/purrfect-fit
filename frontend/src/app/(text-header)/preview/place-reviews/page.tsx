import { notFound } from "next/navigation";
import { ReviewPreview } from "@/features/place-reviews/components/ReviewPreview";

export default async function Page({ searchParams }: PageProps<"/preview/place-reviews">) {
  if (process.env.NODE_ENV !== "development" && process.env.PLACE_REVIEW_PREVIEW !== "1") notFound();
  const { place, view } = await searchParams;
  const kind = place === "hotel" ? "hotel" : "grooming";
  const screen = typeof view === "string" ? view : "detail";
  return <ReviewPreview key={kind + screen} kind={kind} screen={screen} />;
}
