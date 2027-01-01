import type { AllergyStatus, PetGender, PetImage, PetNeuterStatus } from "@/entities/pet/types";
/** 입력 중인 값. 숫자도 입력한 글자 그대로 둔다. */
export type DogProfileForm = {
  name: string;
  breed: string; // 견종 코드. 모르면 빈 글자
  ageMode: "birthDate" | "age";
  birthDate: string;
  age: string;
  ageUnit: "year" | "month";
  gender: PetGender;
  neuterStatus: PetNeuterStatus;
  weightKg: string;
  neckCm: string;
  chestCm: string;
  backCm: string;
  allergyStatus: AllergyStatus;
  allergies: string[];
  likes: string[];
  dislikes: string[];
  images: PetImage[];
};

export type FormErrors = Partial<Record<keyof DogProfileForm, string>>;

export type SetField = <K extends keyof DogProfileForm>(
  key: K,
  value: DogProfileForm[K],
) => void;
