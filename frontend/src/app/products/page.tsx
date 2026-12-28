import { ListTransition } from "@/features/catalog/components/ListTransition";
import { ProductList } from "@/features/catalog/components/ProductList";
import type { Search } from "@/features/catalog/types";

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  return <ListTransition><ProductList search={await searchParams} /></ListTransition>;
}
