import type { Metadata } from "next";
import { ShopLayout } from "@/components/ShopLayout";

export const metadata: Metadata = { title: "아이 프로필 | 이렇개 딱맞냥" };

export default function DogProfileLayout({ children }: LayoutProps<"/dog-profile">) {
  return <ShopLayout>{children}</ShopLayout>;
}
