import type { Metadata } from "next";
import { fetchMyInquiries } from "@/features/my-page/api";
import { InquiryPage } from "@/features/my-page/components/InquiryPage";

export const metadata: Metadata = { title: "상품 문의 | 이렇개딱맞냥" };

export default async function InquiriesRoute() {
  return <InquiryPage inquiries={await fetchMyInquiries()} />;
}
