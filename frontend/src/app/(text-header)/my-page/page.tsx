import { fetchMyInquiries } from "@/features/my-page/api";
import { MyPage } from "@/features/my-page/components/MyPage";

export default async function MyPagePage() {
  return <MyPage inquiries={await fetchMyInquiries()} />;
}
