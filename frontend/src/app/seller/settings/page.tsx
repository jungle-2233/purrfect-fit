import type { Metadata } from "next";
import { MemberInfo } from "@/features/my-page/components/SettingsPage";
import { SellerFrame } from "@/features/seller/components/SellerFrame";

export const metadata: Metadata = { title: "회원 정보 | 이렇개딱맞냥 판매자센터" };

export default function SellerSettingsRoute() {
  return (
    <SellerFrame title="회원 정보" activeHref="/seller/settings">
      <MemberInfo />
    </SellerFrame>
  );
}
