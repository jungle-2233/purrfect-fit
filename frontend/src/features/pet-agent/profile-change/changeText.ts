import { numberFields } from "@/entities/pet/numberFields";
import type { MeasureKind, PetChange } from "./changesApi";

const FIELDS = { neck_cm: "neckCm", chest_cm: "chestCm", back_cm: "backCm", weight_kg: "weightKg" } as const;

/** 이름, 단위, 프로필 칸 이름 */
export function measureOf(kind: MeasureKind) {
  return numberFields.find(({ key }) => key === FIELDS[kind])!;
}

export function isMeasure(change: PetChange): change is PetChange & { kind: MeasureKind; value: number } {
  return change.kind in FIELDS;
}

export function titleOf(change: PetChange & { previousValue?: number }): string {
  if (change.kind === "allergy") return `${change.name} 알레르기`;
  if (change.kind === "no_allergy") return "알레르기 없음";
  if (change.kind === "weight_loss") return "살이 빠졌어요";
  if (change.kind === "weight_gain") return "살이 쪘어요";
  const { label, unit } = measureOf(change.kind);
  const previous = change.previousValue ?? change.before;
  if (change.isSaved || previous === change.value) return `${label} ${change.value}${unit}`;
  return `${label} ${previous === null ? "모름" : `${previous}${unit}`} → ${change.value}${unit}`;
}

/** 카드를 접었을 때 보여 줄 짧은 이름 */
export function shortOf(change: PetChange): string {
  if (change.kind === "allergy") return change.name ?? "알레르기";
  if (change.kind === "no_allergy") return titleOf(change);
  return isMeasure(change) ? measureOf(change.kind).label : "체중";
}

/** 카드에 보여 줄 줄. 전에 다른 대화에서 저장한 것은 빼고, 같은 항목을 다시 말했으면 마지막 것만 남긴다. */
export function rowsOf(changes: PetChange[], sessionId: string): PetChange[] {
  const mine = changes.filter((change) => change.sessionId === sessionId);
  const keyOf = ({ kind, name }: PetChange) => `${kind}:${name ?? ""}`;
  return mine.filter((change, index) => !mine.slice(index + 1).some((later) => keyOf(later) === keyOf(change)));
}
