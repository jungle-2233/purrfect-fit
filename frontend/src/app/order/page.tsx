import { ShopHeader } from "@/components/ShopHeader";
import { InvalidOrderQuantity, OrderScreen } from "@/features/order/components/OrderScreen";
import { parseOrder } from "@/features/order/directOrder";

export default async function Page({ searchParams }: PageProps<"/order">) {
  const order = parseOrder(await searchParams);
  return (
    <>
      <ShopHeader />
      {order.kind === "invalid-quantity" ? (
        <InvalidOrderQuantity />
      ) : (
        <OrderScreen
          key={order.kind === "direct" ? JSON.stringify(order.line) : "cart"}
          direct={order.kind === "direct" ? order.line : undefined}
        />
      )}
    </>
  );
}
