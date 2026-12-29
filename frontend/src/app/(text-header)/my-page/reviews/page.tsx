import type { Metadata } from "next";
import { ReviewPage } from "@/features/my-page/components/ReviewPage";

export const metadata: Metadata = { title: "후기 모음 | 이렇개딱맞냥" };

export default function ReviewsRoute() {
  return <ReviewPage />;
}
