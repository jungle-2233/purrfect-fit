import { ProductList } from "@/features/catalog/components/ProductList";
import type { Search } from "@/features/catalog/types";

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  return <ProductList search={await searchParams} />;
}
