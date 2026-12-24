import type { Metadata } from "next";
import { ShopLayout } from "@/components/ShopLayout";

export const metadata: Metadata = { title: "사이즈 확인 | 이렇개 딱맞냥" };

export default function SizeCheckLayout({ children }: LayoutProps<"/size-check">) {
  return <ShopLayout>{children}</ShopLayout>;
}
