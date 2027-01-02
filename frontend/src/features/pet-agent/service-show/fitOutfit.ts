import type { ClothSize, DogOutfit } from "@/components/dog-3d/clothItem";

/** 화면에 나온 강아지의 치수(cm). 치수를 안 적은 강아지도 3D를 만들 때 쓴 값이 있다. */
export type BodyCm = { neckCm: number; chestCm: number; backCm: number };

const EASE_CM = { neckCm: 1, chestCm: 1.5 }; // 몸에 맞는 옷이 몸보다 넉넉한 만큼

const nearest = (sizes: ClothSize[], gap: (size: ClothSize) => number) => sizes.reduce((best, size) => (gap(size) < gap(best) ? size : best));
const round = (cm: number) => Math.round(cm * 10) / 10;

/** 조절할 수 있는 범위에서 벗어난 만큼(cm) */
function outOf(min: number | undefined, max: number | null, cm: number): number {
  const top = max ?? cm;
  return Math.max(0, (min ?? top) - cm, cm - top);
}

/**
 * 서비스를 보여 주는 장면에서만 입는, 강아지 몸에 맞춘 옷. 상품의 사이즈 판정이나 입혀보기에는 쓰지 않는다.
 * 하네스는 조여서 맞추므로 범위가 맞는 사이즈를 고른다. 옷은 사이즈 사이가 6cm나 벌어져 헐렁해 보이므로, 가장 가까운 사이즈를 몸에 맞게 줄이거나 늘린다.
 * 모자는 머리를 재서 만들므로 그대로 둔다.
 */
export function fitOutfit(outfit: DogOutfit, body: BodyCm | null): DogOutfit {
  const { item } = outfit;
  if (!body || item.headwear) return outfit;
  if (item.templateType === "harness") {
    const { sizeLabel } = nearest(item.sizes, (size) => outOf(size.chestMinCm, size.chestCm, body.chestCm) + outOf(size.neckMinCm, size.neckCm, body.neckCm));
    return { ...outfit, sizeLabel };
  }
  const size = nearest(item.sizes, ({ chestCm }) => Math.abs((chestCm ?? Infinity) - body.chestCm - EASE_CM.chestCm));
  if (!size.chestCm || !size.backCm) return outfit;
  const chestCm = round(body.chestCm + EASE_CM.chestCm);
  const fitted = {
    ...size,
    chestCm,
    neckCm: round(body.neckCm + EASE_CM.neckCm),
    backCm: round(Math.min((size.backCm * chestCm) / size.chestCm, body.backCm)), // 꼬리를 덮지 않게
  };
  return { ...outfit, item: { ...item, sizes: [fitted] }, sizeLabel: fitted.sizeLabel };
}

/** 치수가 그대로면 같은 옷을 그대로 돌려준다. 그래야 입은 옷을 또 갈아입지 않는다. */
export function createFitter(measure: () => BodyCm | null) {
  const made = new Map<DogOutfit, { key: string; fitted: DogOutfit }>();
  return (outfit: DogOutfit): DogOutfit => {
    const body = measure(), key = JSON.stringify(body), old = made.get(outfit);
    if (old?.key === key) return old.fitted;
    const fitted = fitOutfit(outfit, body);
    made.set(outfit, { key, fitted });
    return fitted;
  };
}
