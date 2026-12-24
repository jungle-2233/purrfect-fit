import type { Measures, PartKey, ProductSize, Verdict } from "./types";

// shortcut: 백엔드가 없어 사이즈 판정을 임시로 프론트에서 한다. 판정 API가 생기면 이 파일의 규칙과 테스트를
// 백엔드로 옮기고, 화면은 API가 준 결과만 보여 주도록 수정해야 한다.

export const PARTS = [
  { key: "neckCm", label: "목", fullLabel: "목둘레" },
  { key: "chestCm", label: "가슴", fullLabel: "가슴둘레" },
  { key: "backCm", label: "등", fullLabel: "등 길이" },
] as const;

const KEYS: PartKey[] = PARTS.map(({ key }) => key);

// shortcut: '맞음'으로 볼 여유(cm)를 임시로 0~5로 둔다. 팀이 기준과 '애매' 구간을 정하면 여기를 바꾼다.
const MAX_SLACK = 5;

export function labelOf(key: PartKey): string {
  return PARTS.find((part) => part.key === key)!.label;
}

/** 옷이 몸보다 몇 cm 큰지. 한쪽이라도 모르면 null이다. */
export function slackOf(size: Measures, dog: Measures, key: PartKey): number | null {
  const garment = size[key];
  const body = dog[key];
  if (garment === null || body === null) return null;
  return Math.round((garment - body) * 10) / 10;
}

function distance(slack: number): number {
  if (slack < 0) return -slack;
  return Math.max(0, slack - MAX_SLACK);
}

/** 아는 부위 가운데 기준에서 가장 많이 벗어난 곳. 모두 기준 안이면 null이다. */
export function worstPart(size: Measures, dog: Measures): { key: PartKey; slack: number } | null {
  let worst: { key: PartKey; slack: number } | null = null;
  for (const key of KEYS) {
    const slack = slackOf(size, dog, key);
    if (slack === null || distance(slack) === 0) continue;
    if (!worst || distance(slack) > distance(worst.slack)) worst = { key, slack };
  }
  return worst;
}

/** 아는 치수만으로 가장 가까운 사이즈. 비교할 치수가 하나도 없으면 null이다. */
export function closestSize(sizes: ProductSize[], dog: Measures): ProductSize | null {
  const gap = (size: ProductSize) => distance(worstPart(size, dog)?.slack ?? 0);
  return sizes
    .filter((size) => KEYS.some((key) => slackOf(size, dog, key) !== null))
    .reduce<ProductSize | null>((best, size) => (best && gap(best) <= gap(size) ? best : size), null);
}

/** 하나라도 모르면 '맞음'이라고 하지 않는다. */
export function judge(sizes: ProductSize[], dog: Measures): Verdict {
  const isComplete = (size: ProductSize) => KEYS.every((key) => size[key] !== null);
  const missingInProduct = KEYS.filter((key) => sizes.some((size) => size[key] === null));
  if (!sizes.some(isComplete)) {
    return { status: "unknownProduct", missing: sizes.length ? missingInProduct : KEYS };
  }

  const missing = KEYS.filter((key) => dog[key] === null);
  if (missing.length > 0) return { status: "unknownDog", missing };

  const size = sizes.find((candidate) => isComplete(candidate) && !worstPart(candidate, dog));
  if (size) return { status: "fit", size };

  // 치수가 빠진 사이즈가 맞을 수도 있으니 '맞는 사이즈가 없다'고 단정하지 않는다.
  const closest = closestSize(sizes, dog);
  if (missingInProduct.length > 0 || !closest) {
    return { status: "unknownProduct", missing: missingInProduct };
  }
  return { status: "unfit", closest };
}

/** 예: "S 사이즈는 가슴이 3cm 작아서 끼어요" */
export function describeMisfit(size: ProductSize, dog: Measures): string | null {
  const worst = worstPart(size, dog);
  if (!worst) return null;
  const label = labelOf(worst.key);
  return worst.slack < 0
    ? `${size.name} 사이즈는 ${label}이 ${-worst.slack}cm 작아서 끼어요`
    : `${size.name} 사이즈는 ${label} 여유가 ${worst.slack}cm라 헐렁해요`;
}
