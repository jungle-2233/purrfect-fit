import type { Metadata } from "next";
import { ShopLayout } from "@/components/ShopLayout";

export const metadata: Metadata = { title: "마이페이지 | 이렇개 딱맞냥" };

export default function MyPageLayout({ children }: LayoutProps<"/my-page">) {
  return <ShopLayout>{children}</ShopLayout>;
}
