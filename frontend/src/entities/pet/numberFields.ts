import type { DogProfile } from "./types";

/** 숫자로 적는 강아지 정보 */
export const numberFields = [
  // max보다 크면 잘못 적었을 수 있어 저장할 때 한 번 더 묻는다. 넉넉하게 잡은 값이라 막지는 않는다.
  { key: "weightKg", label: "몸무게", unit: "kg", max: 100 },
  { key: "neckCm", label: "목둘레", unit: "cm", max: 100 },
  { key: "chestCm", label: "가슴둘레", unit: "cm", max: 150 },
  { key: "backCm", label: "등 길이", unit: "cm", max: 120 },
] as const;

type Numbers = Partial<Pick<DogProfile, (typeof numberFields)[number]["key"]>>;

/** 이번에 고친 치수 가운데 너무 큰 값. 예: ["가슴둘레 380cm"] */
export function hugeNumbers(next: Numbers, saved: Numbers | null): string[] {
  return numberFields
    .filter(({ key, max }) => (next[key] ?? 0) > max && next[key] !== saved?.[key])
    .map(({ key, label, unit }) => `${label} ${next[key]}${unit}`);
}
