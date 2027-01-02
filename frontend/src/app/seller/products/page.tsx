import { ProductListPage } from "@/features/seller/components/products/ProductListPage";

/** ?status=sold_out처럼 열면 그 판매 상태의 상품부터 보여 준다. */
export default async function ProductListRoute({ searchParams }: PageProps<"/seller/products">) {
  const { status } = await searchParams;
  return <ProductListPage key={String(status)} initialStatus={status} />;
}
