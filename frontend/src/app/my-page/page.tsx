import { fetchMyInquiries, fetchMyReviews } from "@/features/my-page/api";
import { MyPage } from "@/features/my-page/components/MyPage";

export default async function MyPagePage() {
  const [reviews, inquiries] = await Promise.all([fetchMyReviews(), fetchMyInquiries()]);
  return <MyPage reviews={reviews} inquiries={inquiries} />;
}
