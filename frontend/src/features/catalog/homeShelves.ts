import { listProducts, productImage, type ProductSummary } from "@/entities/product/api";
import type { BestTabKey } from "./homeData";

function card(item: ProductSummary) {
  return { ...item, imageUrl: productImage(item), imageFit: "contain",
    price: item.price.toLocaleString("ko-KR") + "원" };
}

export function buildShelves(all: ProductSummary[], clothes: ProductSummary[], walk: ProductSummary[],
  food: ProductSummary[], snack: ProductSummary[]) {
  const edible = [...food, ...snack];
  const top = (items: ProductSummary[]) => [...items]
    .sort((a, b) => Number(a.isSoldOut) - Number(b.isSoldOut) || b.reviewCount - a.reviewCount)
    .slice(0, 4).map(card);
  const best = {
    all: top(all), wear: top(clothes), walk: top(walk), food: top(edible),
  } satisfies Record<BestTabKey, ReturnType<typeof card>[]>;
  const mixed = food.flatMap((item, i) => snack[i] ? [item, snack[i]] : [item]);
  return { best, foodSnacks: [...mixed, ...snack.slice(food.length)].slice(0, 4).map(card),
    latest: all.slice(0, 8).map(card) };
}

export type Shelves = ReturnType<typeof buildShelves>;

export async function loadHomeShelves() {
  const [all, clothes, walk, food, snack] = await Promise.all(
    ["", "clothes", "outdoor", "food", "snack"].map(category => listProducts("", category, "latest", 1)),
  );
  return buildShelves(all.items, clothes.items, walk.items, food.items, snack.items);
}
