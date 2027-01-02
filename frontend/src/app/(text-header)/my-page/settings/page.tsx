import type { Metadata } from "next";
import { SellerRedirect } from "@/components/SellerRedirect";
import { SettingsPage } from "@/features/my-page/components/SettingsPage";

export const metadata: Metadata = { title: "회원 정보 | 이렇개딱맞냥" };

export default function SettingsRoute() {
  return <SellerRedirect to="/seller/settings"><SettingsPage /></SellerRedirect>;
}
