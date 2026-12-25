import { ShopHeader } from "@/components/ShopHeader";
import { InvalidOrderQuantity, OrderScreen } from "@/features/order/components/OrderScreen";
import { parseOrder } from "@/features/order/directOrder";
import { CART_LIMIT } from "@/entities/cart/cart";

export default async function Page({ searchParams }: PageProps<"/order">) {
  const order = parseOrder(await searchParams, CART_LIMIT);
  const direct = order.kind === "multiple" ? order.lines : order.kind === "direct" ? [order.line] : undefined;
  return (
    <>
      <ShopHeader />
      {order.kind === "invalid-quantity" ? (
        <InvalidOrderQuantity />
      ) : (
        <OrderScreen key={JSON.stringify(direct) ?? "cart"} direct={direct} />
      )}
    </>
  );
}
