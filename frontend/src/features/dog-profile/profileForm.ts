import type { DogProfile } from "@/entities/pet/types";
import type { DogProfileForm, FormErrors } from "./types";

export const emptyForm: DogProfileForm = {
  name: "",
  breed: "",
  ageMode: "age",
  birthDate: "",
  age: "",
  weightKg: "",
  neckCm: "",
  chestCm: "",
  backCm: "",
  allergyStatus: "unknown",
  allergies: [],
  preferences: [],
  photoUrl: null,
};

const numberFields = [
  ["weightKg", "몸무게는"],
  ["neckCm", "목둘레는"],
  ["chestCm", "가슴둘레는"],
  ["backCm", "등 길이는"],
] as const;

export function toDateString(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function ageOn(birthDate: string, today: string): number {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return today.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

function birthDateFromAge(age: number, today: string): string {
  // 2월 29일에서 몇 년을 빼면 없는 날짜가 될 수 있다.
  const monthDay = today.slice(5) === "02-29" ? "02-28" : today.slice(5);
  return `${Number(today.slice(0, 4)) - age}-${monthDay}`;
}

function toNumber(text: string): number | null {
  return text.trim() === "" ? null : Number(text);
}

export function toForm(profile: DogProfile, today: string): DogProfileForm {
  const { birthDate, isBirthDateEstimated } = profile;
  const knowsBirthDate = birthDate !== null && !isBirthDateEstimated;
  return {
    name: profile.name,
    breed: profile.breed ?? "",
    ageMode: knowsBirthDate ? "birthDate" : "age",
    birthDate: knowsBirthDate ? birthDate : "",
    age:
      birthDate !== null && isBirthDateEstimated
        ? String(ageOn(birthDate, today))
        : "",
    weightKg: profile.weightKg?.toString() ?? "",
    neckCm: profile.neckCm?.toString() ?? "",
    chestCm: profile.chestCm?.toString() ?? "",
    backCm: profile.backCm?.toString() ?? "",
    allergyStatus: profile.allergyStatus,
    allergies: profile.allergies,
    preferences: profile.preferences,
    photoUrl: profile.photoUrl,
  };
}

/** 빈칸은 '모름'이라 오류가 아니다. label에는 조사까지 넣는다. 예: "가슴둘레는" */
export function numberError(text: string, label: string): string | undefined {
  const value = text.trim();
  if (!value || (/^\d+(\.\d+)?$/.test(value) && Number(value) > 0)) return undefined;
  return `${label} 0보다 큰 숫자로 입력해 주세요.`;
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
  for (const [key, label] of numberFields) {
    const error = numberError(form[key], label);
    if (error) errors[key] = error;
  }
  // '있어요'인데 원료가 없으면 간식 판정에서 빠뜨릴 수 있다.
  if (form.allergyStatus === "has" && form.allergies.length === 0) {
    errors.allergies = "제외할 원료를 하나 이상 추가해 주세요.";
  }
  return errors;
}

/** validate를 통과한 값만 넣는다. */
export function toProfile(
  form: DogProfileForm,
  saved: DogProfile | null,
  today: string,
): DogProfile {
  const isAge = form.ageMode === "age";
  let birthDate: string | null = form.birthDate || null;
  if (isAge) {
    const age = toNumber(form.age);
    // 나이를 고치지 않았으면 처음 추정한 날짜를 지킨다. 저장할 때마다 어려지는 것을 막는다.
    const keepsSaved =
      saved?.isBirthDateEstimated &&
      saved.birthDate !== null &&
      ageOn(saved.birthDate, today) === age;
    if (age === null) birthDate = null;
    else if (keepsSaved) birthDate = saved.birthDate;
    else birthDate = birthDateFromAge(age, today);
  }
  return {
    name: form.name.trim(),
    breed: form.breed.trim() || null,
    birthDate,
    isBirthDateEstimated: isAge && birthDate !== null,
    weightKg: toNumber(form.weightKg),
    neckCm: toNumber(form.neckCm),
    chestCm: toNumber(form.chestCm),
    backCm: toNumber(form.backCm),
    allergyStatus: form.allergyStatus,
    allergies: form.allergyStatus === "has" ? form.allergies : [],
    preferences: form.preferences,
    photoUrl: form.photoUrl,
  };
}
