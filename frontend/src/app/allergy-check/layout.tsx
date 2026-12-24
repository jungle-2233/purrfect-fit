import type { Metadata } from "next";
import { ShopLayout } from "@/components/ShopLayout";

export const metadata: Metadata = { title: "알레르기 확인 | 이렇개 딱맞냥" };

export default function AllergyCheckLayout({ children }: LayoutProps<"/allergy-check">) {
  return <ShopLayout>{children}</ShopLayout>;
}
