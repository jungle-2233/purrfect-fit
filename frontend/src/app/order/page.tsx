import { ShopHeader } from "@/components/ShopHeader";
import { InvalidOrderQuantity, OrderScreen } from "@/features/order/components/OrderScreen";
import { parseOrder } from "@/features/order/directOrder";

export default async function Page({ searchParams }: PageProps<"/order">) {
  const order = parseOrder(await searchParams);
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
