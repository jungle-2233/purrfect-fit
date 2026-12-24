export type AllergyStatus = "unknown" | "none" | "has";

/** 저장되는 강아지 정보. 모르는 값은 0이 아니라 null이다. */
export type DogProfile = {
  name: string;
  breed: string | null;
  birthDate: string | null; // YYYY-MM-DD
  isBirthDateEstimated: boolean;
  weightKg: number | null;
  neckCm: number | null;
  chestCm: number | null;
  backCm: number | null;
  allergyStatus: AllergyStatus;
  allergies: string[];
  preferences: string[];
  photoUrl: string | null;
};

/** 입력 중인 값. 숫자도 입력한 글자 그대로 둔다. */
export type DogProfileForm = {
  name: string;
  breed: string;
  ageMode: "birthDate" | "age";
  birthDate: string;
  age: string;
  weightKg: string;
  neckCm: string;
  chestCm: string;
  backCm: string;
  allergyStatus: AllergyStatus;
  allergies: string[];
  preferences: string[];
  photoUrl: string | null;
};

export type FormErrors = Partial<Record<keyof DogProfileForm, string>>;

export type SetField = <K extends keyof DogProfileForm>(
  key: K,
  value: DogProfileForm[K],
) => void;
