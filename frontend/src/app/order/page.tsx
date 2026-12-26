import { ShopHeader } from "@/components/ShopHeader";
import { InvalidOrder, OrderScreen } from "@/features/order/components/OrderScreen";
import { parseOrder } from "@/features/order/directOrder";

export default async function Page({ searchParams }: PageProps<"/order">) {
  const order = parseOrder(await searchParams);
  const direct = order.kind === "multiple" ? order.lines : order.kind === "direct" ? [order.line] : undefined;
  return (
    <>
      <ShopHeader />
      {order.kind === "invalid-quantity" || order.kind === "invalid-option" || order.kind === "invalid-product" ? (
        <InvalidOrder reason={order.kind} />
      ) : (
        <OrderScreen key={JSON.stringify(direct) ?? "cart"} direct={direct} />
      )}
    </>
  );
}
