import { SellerRedirect } from "@/components/SellerRedirect";
import { fetchMyInquiries } from "@/features/my-page/api";
import { MyPage } from "@/features/my-page/components/MyPage";

export default async function MyPagePage() {
  return <SellerRedirect to="/seller"><MyPage inquiries={await fetchMyInquiries()} /></SellerRedirect>;
}
