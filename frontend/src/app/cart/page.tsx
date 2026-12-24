import { CartScreen } from "@/features/cart/components/CartScreen";

export default async function Page({ searchParams }: PageProps<"/cart">) {
  const { from } = await searchParams;
  return <CartScreen from={from} />;
}
