import { ShopHeader } from "@/components/ShopHeader";
import { OrderScreen } from "@/features/order/components/OrderScreen";

export default async function Page({ searchParams }: PageProps<"/order">) {
  const { product, option } = await searchParams;
  const direct = product !== undefined ? {
    productId: typeof product === "string" ? product : "",
    option: typeof option === "string" ? option : "",
    quantity: 1,
  } : undefined;
  return <><ShopHeader /><OrderScreen direct={direct} /></>;
}
