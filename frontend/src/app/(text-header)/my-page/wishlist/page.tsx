import type { Metadata } from "next";
import { WishlistPage } from "@/features/my-page/components/WishlistPage";

export const metadata: Metadata = { title: "찜한 상품 | 이렇개딱맞냥" };

export default function WishlistRoute() {
  return <WishlistPage />;
}
