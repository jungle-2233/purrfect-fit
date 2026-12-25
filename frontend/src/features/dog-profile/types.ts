import type { AllergyStatus, PetImage } from "@/entities/pet/types";
/** 입력 중인 값. 숫자도 입력한 글자 그대로 둔다. */
export type DogProfileForm = {
  name: string;
  breed: string;
  ageMode: "birthDate" | "age";
  birthDate: string;
  age: string;
  ageUnit: "year" | "month";
  weightKg: string;
  neckCm: string;
  chestCm: string;
  backCm: string;
  allergyStatus: AllergyStatus;
  allergies: string[];
  preferences: string[];
  images: PetImage[];
};

export type FormErrors = Partial<Record<keyof DogProfileForm, string>>;

export type SetField = <K extends keyof DogProfileForm>(
  key: K,
  value: DogProfileForm[K],
) => void;
