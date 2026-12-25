export type AllergyStatus = "unknown" | "none" | "has";

/** 강아지 사진 방향. 백엔드 PetImage.angle과 같은 값이고, 왼쪽과 오른쪽은 강아지 기준이다. */
export type PetImageAngle = "front" | "left" | "right" | "back" | "belly";

export type PetImage = { angle: PetImageAngle; imageUrl: string };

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
  photoUrl: string | null; // 정면 사진. images의 front와 같다
  images: PetImage[];
};

// shortcut: 데모 로그인용 강아지 모양. DogProfile과 합칠 때까지 둘 다 둔다
export interface MockPetProfile {
  petId: string;
  name: string;
  breed: string;
  ageYears: number;
  weightKg: number;
  chestCm: number | null;
  backLengthCm: number | null;
  confirmedAllergens: string[];
  preferences: string[];
  missingMeasurements: string[];
}
