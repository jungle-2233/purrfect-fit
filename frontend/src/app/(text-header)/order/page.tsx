import type { Metadata } from "next";
import { BuyerOnly } from "@/components/BuyerOnly";
import { InvalidOrder, OrderScreen } from "@/features/order/components/OrderScreen";
import { parseOrder } from "@/features/order/directOrder";
import { OrderedDog } from "@/features/pet-agent/components/OrderedDog";

export const metadata: Metadata = { title: "주문서 | 이렇개딱맞냥" };

export default async function Page({ searchParams }: PageProps<"/order">) {
  const order = parseOrder(await searchParams);
  const direct = order.kind === "multiple" ? order.lines : order.kind === "direct" ? [order.line] : undefined;
  return order.kind === "invalid-quantity" || order.kind === "invalid-option" || order.kind === "invalid-product" ? (
    <InvalidOrder reason={order.kind} />
  ) : (
    <BuyerOnly>
      <OrderScreen key={JSON.stringify(direct) ?? "cart"} direct={direct} OrderedDog={OrderedDog} />
    </BuyerOnly>
  );
}
