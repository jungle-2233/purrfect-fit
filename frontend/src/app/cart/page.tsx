import type { Metadata } from "next";
import { CartScreen } from "@/features/cart/components/CartScreen";

export const metadata: Metadata = { title: "장바구니 | 이렇개딱맞냥" };

export default async function Page({ searchParams }: PageProps<"/cart">) {
  const { from, issue } = await searchParams;
  return <CartScreen from={from} orderIssue={issue === "checkout"} />;
}
