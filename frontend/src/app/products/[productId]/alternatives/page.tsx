import type { Metadata } from "next";
import { AlternativesPage } from "@/features/catalog/components/AlternativesPage";

export const metadata: Metadata = { title: "대체 상품 비교 | 이렇개딱맞냥" };

export default async function Page({ params }: { params: Promise<{ productId: string }> }) {
  return <AlternativesPage productId={(await params).productId} />;
}
