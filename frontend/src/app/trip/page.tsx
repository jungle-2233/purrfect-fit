import { notFound } from "next/navigation";
import { ShopHeader } from "@/components/ShopHeader";
import { ShoppingList } from "@/features/pet-agent/components/ShoppingList";

export default function Page() {
  if (process.env.TRIP_DEMO !== "1") notFound();
  return <><ShopHeader /><ShoppingList /></>;
}
