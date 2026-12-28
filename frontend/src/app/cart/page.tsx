import { CartScreen } from "@/features/cart/components/CartScreen";

export default async function Page({ searchParams }: PageProps<"/cart">) {
  const { from, issue } = await searchParams;
  return <CartScreen from={from} orderIssue={issue === "checkout"} />;
}
