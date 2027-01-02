import type { Metadata } from "next";
import { AddressPage } from "@/features/my-page/components/AddressPage";

export const metadata: Metadata = { title: "배송지 관리 | 이렇개딱맞냥" };

export default function AddressesRoute() {
  return <AddressPage />;
}
