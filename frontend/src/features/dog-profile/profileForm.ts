import { imagesOf, imageUrlOf } from "@/entities/pet/images";
import type { DogProfile, DogProfileInput } from "@/entities/pet/types";
import { ageOn, monthsOn, toDateString } from "@/lib/date";
import { numberError } from "@/lib/numberError";
import type { DogProfileForm, FormErrors } from "./types";

export const emptyForm: DogProfileForm = {
  name: "",
  breed: "",
  ageMode: "age",
  birthDate: "",
  age: "",
  ageUnit: "year",
  weightKg: "",
  neckCm: "",
  chestCm: "",
  backCm: "",
  allergyStatus: "unknown",
  allergies: [],
  likes: [],
  dislikes: [],
  images: [],
};

const numberFields = [
  // max보다 크면 잘못 적었을 수 있어 저장할 때 한 번 더 묻는다. 넉넉하게 잡은 값이라 막지는 않는다.
  { key: "weightKg", label: "몸무게", unit: "kg", max: 100 },
  { key: "neckCm", label: "목둘레", unit: "cm", max: 100 },
  { key: "chestCm", label: "가슴둘레", unit: "cm", max: 150 },
  { key: "backCm", label: "등 길이", unit: "cm", max: 120 },
] as const;

function birthDateFromMonths(months: number, today: string): string {
  const [year, month, day] = today.split("-").map(Number);
  // 5월 31일에서 석 달을 빼면 없는 날짜가 된다. 그달의 마지막 날로 맞춘다.
  const lastDay = new Date(year, month - months, 0).getDate();
  return toDateString(new Date(year, month - 1 - months, Math.min(day, lastDay)));
}

function toNumber(text: string): number | null {
  return text.trim() === "" ? null : Number(text);
}

export function toForm(profile: DogProfile, today: string): DogProfileForm {
  const { birthDate, isBirthDateEstimated } = profile;
  const knowsBirthDate = birthDate !== null && !isBirthDateEstimated;
  const estimatedMonths = birthDate !== null && isBirthDateEstimated ? monthsOn(birthDate, today) : null;
  const isUnderOne = estimatedMonths !== null && estimatedMonths < 12;
  return {
    name: profile.name,
    breed: profile.breed ?? "",
    ageMode: knowsBirthDate ? "birthDate" : "age",
    birthDate: knowsBirthDate ? birthDate : "",
    age: estimatedMonths === null ? "" : String(isUnderOne ? estimatedMonths : Math.floor(estimatedMonths / 12)),
    ageUnit: isUnderOne ? "month" : "year",
    weightKg: profile.weightKg?.toString() ?? "",
    neckCm: profile.neckCm?.toString() ?? "",
    chestCm: profile.chestCm?.toString() ?? "",
    backCm: profile.backCm?.toString() ?? "",
    allergyStatus: profile.allergyStatus,
    allergies: profile.allergies.map(({ name }) => name),
    likes: profile.preferences.like,
    dislikes: profile.preferences.dislike,
    images: imagesOf(profile),
  };
}

export function validate(form: DogProfileForm, today: string): FormErrors {
  const errors: FormErrors = {};
  if (!form.name.trim()) errors.name = "이름을 입력해 주세요.";
  if (form.ageMode === "birthDate" && form.birthDate > today) {
    errors.birthDate = "오늘보다 뒤의 날짜는 넣을 수 없어요.";
  }
  if (form.ageMode === "age" && !/^\d{0,2}$/.test(form.age.trim())) {
    errors.age = "나이는 숫자로 입력해 주세요. 예: 3";
  }
  for (const { key, label } of numberFields) {
    const error = numberError(form[key], `${label}는`);
    if (error) errors[key] = error;
  }
  // '있어요'인데 원료가 없으면 간식 판정에서 빠뜨릴 수 있다.
  if (form.allergyStatus === "has" && form.allergies.length === 0) {
    errors.allergies = "제외할 원료를 하나 이상 추가해 주세요.";
  }
  return errors;
}

/** 처음 등록할 때 단계마다 확인하는 칸. 마지막 단계는 저장하면서 전부 확인한다. */
const STEP_FIELDS: Record<number, (keyof FormErrors)[]> = {
  1: ["name", "birthDate", "age"],
  2: ["allergies"],
};

export function validateStep(form: DogProfileForm, step: number, today: string): FormErrors {
  const errors = validate(form, today);
  return Object.fromEntries(Object.entries(errors).filter(([key]) => STEP_FIELDS[step].includes(key as keyof FormErrors)));
}

/** 이번에 고친 치수 가운데 너무 큰 값. 예: ["가슴둘레 380cm"] */
export function hugeNumbers(next: DogProfileInput, saved: DogProfile | null): string[] {
  return numberFields
    .filter(({ key, max }) => (next[key] ?? 0) > max && next[key] !== saved?.[key])
    .map(({ key, label, unit }) => `${label} ${next[key]}${unit}`);
}

/** validate를 통과한 값만 넣는다. */
export function toProfile(
  form: DogProfileForm,
  saved: DogProfile | null,
  today: string,
): DogProfileInput {
  const isAge = form.ageMode === "age";
  let birthDate: string | null = form.birthDate || null;
  if (isAge) {
    const age = toNumber(form.age);
    // 나이를 고치지 않았으면 처음 추정한 날짜를 지킨다. 저장할 때마다 어려지는 것을 막는다.
    const keepsSaved =
      saved?.isBirthDateEstimated &&
      saved.birthDate !== null &&
      (form.ageUnit === "month" ? monthsOn : ageOn)(saved.birthDate, today) === age;
    if (age === null) birthDate = null;
    else if (keepsSaved) birthDate = saved.birthDate;
    else birthDate = birthDateFromMonths(form.ageUnit === "month" ? age : age * 12, today);
  }
  return {
    name: form.name.trim(),
    breed: form.breed || null,
    birthDate,
    isBirthDateEstimated: isAge && birthDate !== null,
    weightKg: toNumber(form.weightKg),
    neckCm: toNumber(form.neckCm),
    chestCm: toNumber(form.chestCm),
    backCm: toNumber(form.backCm),
    allergyStatus: form.allergyStatus,
    allergies: form.allergyStatus === "has"
      // 새로 적은 이름의 코드는 서버가 찾는다.
      ? form.allergies.map((name) => saved?.allergies.find((allergy) => allergy.name === name) ?? { code: null, name })
      : [],
    preferences: { like: form.likes, dislike: form.dislikes },
    photoUrl: imageUrlOf(form.images, "front"),
    images: form.images,
  };
}
