import type { DogProfile, DogProfileInput, PetAllergy } from "./types";

const PLAIN_FIELDS = [
  "name", "breed", "birthDate", "isBirthDateEstimated", "gender", "neuterStatus",
  "weightKg", "neckCm", "chestCm", "backCm",
] as const;

/** 이름이 달라도 코드가 같으면 같은 원료다. 새로 적은 원료와 사전에 없는 원료는 코드가 없어 이름으로 비교한다. */
const hasIngredient = (allergies: PetAllergy[], { code, name }: PetAllergy) =>
  allergies.some((allergy) => allergy.name === name || (code !== null && allergy.code === code));
const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function isAllergyChanged(next: DogProfileInput, saved: DogProfile): boolean {
  return (
    next.allergyStatus !== saved.allergyStatus ||
    next.allergies.length !== saved.allergies.length ||
    next.allergies.some((allergy) => !hasIngredient(saved.allergies, allergy))
  );
}

/** 서버의 최신 목록에 보호자가 더하거나 뺀 원료만 반영한다. 그 사이 추천 대화가 더한 원료는 남는다. */
function mergeAllergies(next: PetAllergy[], saved: PetAllergy[], latest: PetAllergy[]): PetAllergy[] {
  const merged = [
    ...latest.filter((allergy) => hasIngredient(next, allergy) || !hasIngredient(saved, allergy)),
    ...next.filter((allergy) => !hasIngredient(saved, allergy) && !hasIngredient(latest, allergy)),
  ];
  return merged.length > 0 ? merged : next;
}

/** 이대로 저장하면 서버의 원료가 모두 지워질 때 보호자에게 물을 문구. 되살릴 수 없어 저장하기 전에 묻는다. 지울 것이 없으면 null이다. */
export function eraseQuestion(next: DogProfileInput, saved: DogProfile | null, latest: DogProfile | null): string | null {
  if (!saved || !latest?.allergies.length || next.allergyStatus === "has" || !isAllergyChanged(next, saved)) return null;
  return `저장된 ${latest.allergies.map(({ name }) => name).join(", ")} 알레르기가 지워져요. 바꿀까요?`;
}

/** 화면에서 고친 칸만 고른다. saved는 화면을 열 때의 값, latest는 저장하기 직전에 다시 읽은 값이다. */
export function changesOf(next: DogProfileInput, saved: DogProfile, latest: DogProfile): Partial<DogProfileInput> {
  const changes: Partial<DogProfileInput> = Object.fromEntries(
    PLAIN_FIELDS.filter((key) => next[key] !== undefined && next[key] !== saved[key]).map((key) => [key, next[key]]),
  );
  if (isAllergyChanged(next, saved)) {
    changes.allergyStatus = next.allergyStatus;
    changes.allergies = next.allergyStatus === "has" ? mergeAllergies(next.allergies, saved.allergies, latest.allergies) : [];
  }
  if (!isSame(next.preferences, saved.preferences)) changes.preferences = next.preferences;
  return changes;
}
