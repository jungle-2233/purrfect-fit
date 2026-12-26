import { breedName } from "@/entities/pet/breeds";
import type { DogProfile } from "@/entities/pet/types";
import { ageOn, monthsOn } from "@/lib/date";
import type { Standard } from "./types";

const PARTS = [
  { key: "neckCm", label: "목", fullLabel: "목둘레" },
  { key: "chestCm", label: "가슴", fullLabel: "가슴둘레" },
  { key: "backCm", label: "등", fullLabel: "등 길이" },
] as const;

/** 예: "약 7살 · 말티즈 · 4.2kg". 모르는 값은 뺀다. */
export function basicInfo(dog: DogProfile, today: string): string {
  const years = dog.birthDate ? ageOn(dog.birthDate, today) : 0;
  const age = dog.birthDate && `${dog.isBirthDateEstimated ? "약 " : ""}${years > 0 ? `${years}살` : `${monthsOn(dog.birthDate, today)}개월`}`;
  return [age, breedName(dog.breed), dog.weightKg !== null && `${dog.weightKg}kg`].filter(Boolean).join(" · ");
}

function measureStandard(dog: DogProfile): Standard {
  const missing = PARTS.filter(({ key }) => dog[key] === null);
  const base = {
    title: "치수",
    state: `${PARTS.length}개 중 ${PARTS.length - missing.length}개 입력`,
    value: PARTS.map(({ key, label }) => `${label} ${dog[key] === null ? "모름" : `${dog[key]}cm`}`).join(" · "),
  };
  if (missing.length === 0) {
    return { ...base, description: "옷 치수와 비교해서 맞는 사이즈를 알려 드려요." };
  }
  const [first] = missing;
  const name = missing.length === 1 ? first.fullLabel : "빠진 치수";
  return {
    ...base,
    description: `${name}가 ${missing.length === 1 ? "없어서" : "있어서"} 옷이 맞는지는 아직 몰라요.`,
    action: { label: `${name} 넣기`, href: `/dog-profile#${first.key}` },
  };
}

function allergyStandard({ allergyStatus, allergies }: DogProfile): Standard {
  const title = "알레르기";
  if (allergyStatus === "has") {
    return { title, state: "있어요", value: allergies.map(({ name }) => name).join(", "), description: "다르게 적힌 원료 이름도 함께 찾아요." };
  }
  if (allergyStatus === "none") {
    return { title, state: "없어요", value: "없음", description: "알레르기가 생기면 언제든 바꿀 수 있어요." };
  }
  return {
    title,
    state: "아직 몰라요",
    value: "모름",
    description: "아직은 간식을 ‘안전’이라고 하지 않아요.",
    action: { label: "알레르기 알려 주기", href: "/dog-profile#allergyStatus" },
  };
}

/** 좋아하는 것은 그대로, 싫어하는 것은 앞에 "싫어함:"을 붙인다. */
export function preferenceTexts({ like, dislike }: DogProfile["preferences"]): string[] {
  return [...like, ...dislike.map((text) => `싫어함: ${text}`)];
}

function preferenceStandard({ preferences }: DogProfile): Standard {
  const all = preferenceTexts(preferences);
  const [first, ...rest] = all;
  const value = first === undefined ? "아직 없어요" : rest.length ? `${first} 외 ${rest.length}개` : first;
  return { title: "취향", state: `${all.length}개`, value, description: "상품을 추천할 때 참고만 해요." };
}

export function toStandards(dog: DogProfile): Standard[] {
  return [measureStandard(dog), allergyStandard(dog), preferenceStandard(dog)];
}
