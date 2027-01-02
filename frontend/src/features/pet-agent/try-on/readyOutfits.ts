import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { previewOf } from "../bag";
import type { ShoppingTurnResponse, HomeProduct, WorkspaceView } from "../types";

/** 상품 하나의 색상마다 처음 입힐 옷 */
export type Ready = { productId: string; outfits: DogOutfit[] };

/** 3D 옷이 있을 수 있는 상품인지. 하네스도 옷처럼 입혀 본다. */
const isClothes = ({ category, actionLabel }: Pick<HomeProduct, "category" | "actionLabel">) =>
  (category === "clothes" || category === "harness") && actionLabel === "입혀보기";

/** 지금 화면에서 입혀 볼 수 있는 상품들. 보이는 순서대로 */
export function tryOnIds(view: WorkspaceView, products: Pick<HomeProduct, "productId" | "category" | "actionLabel">[], answer?: ShoppingTurnResponse): string[] {
  const { recommended = [], needsCheck = [] } = answer?.result ?? {};
  const seen = view === "results"
    ? [...recommended, ...needsCheck].filter(item => previewOf(item) === "wear")
    : products.filter(isClothes);
  return seen.map(({ productId }) => productId);
}

/**
 * 입고 있는 상품은 색상을 모두, 다른 상품은 누르면 처음 입힐 색상만 고른다.
 * @param aimedId 마우스를 올린 상품. 곧 누를 것이라 맨 앞에 두고 표시한다
 */
export function outfitsInOrder(ready: Ready[], wornProductId: string | null, aimedId: string | null = null): DogOutfit[] {
  const rankOf = ({ productId }: Ready) => (productId === wornProductId ? 1 : productId === aimedId ? 0 : 2);
  return [...ready]
    .sort((a, b) => rankOf(a) - rankOf(b))
    .flatMap((one) => {
      if (rankOf(one) === 1) return one.outfits;
      return one.outfits.slice(0, 1).map((outfit) => (rankOf(one) === 0 ? { ...outfit, isAimed: true } : outfit));
    });
}

const MOST_EARLY = { touch: 2, desk: 7 }; // 다른 화면에서 미리 만들 상품 수

/**
 * 다른 화면을 보는 동안 미리 만들 상품들.
 * @param seen 곧 입혀볼 것 같은 순서대로. 입혀보기를 누른 상품, 보고 있는 상품, 내 옷장을 열면 처음 보일 상품. 없으면 null
 */
export function earlyIds(seen: (string | null)[], isTouch: boolean): string[] {
  const ids = seen.filter((id) => id !== null);
  return [...new Set(ids)].slice(0, isTouch ? MOST_EARLY.touch : MOST_EARLY.desk);
}

const MOST_ASKS = 10; // 옷 하나를 만드는 데 길면 몇 분 걸려, 9분쯤 지켜보고 그만 묻는다

/** 3D 옷이 다 됐는지 다시 물을 때까지 기다릴 시간. 15초, 30초, 그 뒤로는 1분. 그만 물을 때가 되면 null */
export function askAgainMs(asked: number): number | null {
  return asked >= MOST_ASKS ? null : Math.min(15_000 * 2 ** (asked - 1), 60_000);
}

/** 상품마다 지금까지 물은 횟수와 다음에 물을 수 있는 시각. 더 묻지 않으면 at이 Infinity */
export type Asks = Map<string, { count: number; at: number }>;

/** 지금 물을 상품들. 물은 것으로 적어 둔다 */
export function takeDue(ids: string[], asks: Asks, now: number): string[] {
  const due = ids.filter((id) => (asks.get(id)?.at ?? 0) <= now);
  due.forEach((id) => {
    const count = (asks.get(id)?.count ?? 0) + 1;
    asks.set(id, { count, at: now + (askAgainMs(count) ?? Infinity) });
  });
  return due;
}

/** 이 상품들 중 하나를 다시 물을 때까지 남은 시간. 더 물을 것이 없으면 null */
export function nextAskIn(ids: string[], asks: Asks, now: number): number | null {
  const at = Math.min(...ids.map((id) => asks.get(id)?.at ?? 0));
  return at === Infinity ? null : Math.max(0, at - now);
}
