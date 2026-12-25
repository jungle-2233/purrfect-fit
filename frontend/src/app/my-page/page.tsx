import { fetchFrequentExamples, fetchMyInquiries } from "@/features/my-page/api";
import { MyPage } from "@/features/my-page/components/MyPage";

export default async function MyPagePage() {
  const [inquiries, frequentExamples] = await Promise.all([fetchMyInquiries(), fetchFrequentExamples()]);
  return <MyPage inquiries={inquiries} frequentExamples={frequentExamples} />;
}
