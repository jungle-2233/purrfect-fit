import { ShopHeader } from "@/components/ShopHeader";
import { OrderScreen } from "@/features/order/components/OrderScreen";

import { CART_LIMIT } from "@/entities/cart/cart";

export default async function Page({ searchParams }: PageProps<"/order">) {
  const { product, option, quantity } = await searchParams;
  const requestedQuantity = quantity === undefined ? 1 : Number(quantity);
  const direct = product !== undefined ? {
    productId: typeof product === "string" ? product : "",
    option: typeof option === "string" ? option : "",
    quantity: Number.isInteger(requestedQuantity) && requestedQuantity >= 1 && requestedQuantity <= CART_LIMIT ? requestedQuantity : 0,
  } : undefined;
  return <><ShopHeader /><OrderScreen direct={direct} /></>;
}
