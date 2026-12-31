import type { Metadata } from "next";
import { PlaceFavoritesPage } from "@/features/my-page/components/PlaceFavoritesPage";

export const metadata: Metadata = { title: "찜한 업체 | 이렇개딱맞냥" };

export default function PlaceFavoritesRoute() {
  return <PlaceFavoritesPage />;
}
