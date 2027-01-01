import { MyPlaceReviews } from "@/features/place-reviews/components/MyPlaceReviews";
import { MyPageFrame } from "@/features/my-page/components/MyPageFrame";

export const metadata = { title: "내 업체 후기 | 이렇개딱맞냥" };

export default function Page() {
  return <MyPageFrame title="내 업체 후기"><MyPlaceReviews /></MyPageFrame>;
}
