export type AllergyStatus = "unknown" | "none" | "has";
export type PetGender = "female" | "male" | "unknown";
export type PetNeuterStatus = "neutered" | "intact" | "unknown";

/** 강아지 사진 방향. 백엔드 PetImage.angle과 같은 값이고, 왼쪽과 오른쪽은 강아지 기준이다. */
export type PetImageAngle = "front" | "left" | "right" | "back" | "belly";

export type PetImage = { angle: PetImageAngle; imageUrl: string };

/** 알레르기 원료 하나. code는 공통코드 INGREDIENT이고, 사전에 없는 원료면 null이다. */
export type PetAllergy = { code: string | null; name: string };

/** 저장되는 강아지 정보. 모르는 값은 0이 아니라 null이다. */
export type DogProfile = {
  petId: string;
  name: string;
  breed: string | null; // 공통코드 BREED. 화면에는 breedName으로 바꿔 보여 준다
  birthDate: string | null; // YYYY-MM-DD
  isBirthDateEstimated: boolean;
  gender: PetGender;
  neuterStatus: PetNeuterStatus;
  weightKg: number | null;
  neckCm: number | null;
  chestCm: number | null;
  backCm: number | null;
  allergyStatus: AllergyStatus;
  allergies: PetAllergy[];
  preferences: { like: string[]; dislike: string[] };
  photoUrl: string | null; // 정면 사진. images의 front와 같다
  images: PetImage[];
  photosLockedUntil?: string | null; // 이때까지 사진을 바꿀 수 없다(ISO 시각). 지금 바꿀 수 있으면 null
};

/** 저장할 강아지 정보. 성별과 중성화 여부를 생략하면 등록 API가 기본값을 넣는다. */
export type DogProfileInput = Omit<DogProfile, "petId" | "gender" | "neuterStatus"> &
  Partial<Pick<DogProfile, "gender" | "neuterStatus">>;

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
  dislikes?: string[];
  missingMeasurements: string[];
}
