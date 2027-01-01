import { breedName } from "@/entities/pet/breeds";
import { ageOn, monthsOn } from "@/lib/date";
import type { SellerReservationDetail } from "./reservationTypes";

const UNKNOWN = "모름";
const GENDER = { male: "남아", female: "여아", unknown: UNKNOWN };
const NEUTER = { neutered: "했어요", intact: "안 했어요", unknown: UNKNOWN };

type Pet = Pick<
  SellerReservationDetail,
  "breed" | "weightKg" | "birthDate" | "isBirthDateEstimated" | "allergyStatus" | "allergies"
> &
  // 건강 상담에는 성별과 중성화가 없다
  Partial<Pick<SellerReservationDetail, "gender" | "neuterStatus">>;

function ageText({ birthDate, isBirthDateEstimated }: Pet, today: string): string {
  if (!birthDate) return UNKNOWN;
  const years = ageOn(birthDate, today);
  return `${isBirthDateEstimated ? "약 " : ""}${years > 0 ? `${years}살` : `${monthsOn(birthDate, today)}개월`}`;
}

/** 사장님이 알레르기가 없다고 잘못 알지 않게 "없음"과 "확인 안 됨"을 나눈다. */
function allergyText({ allergyStatus, allergies }: Pet): string {
  if (allergyStatus === "none") return "없음";
  if (allergyStatus === "unknown") return "확인 안 됨";
  return allergies.join(", ") || "있음 (이름은 적지 않았어요)";
}

export function petFacts(pet: Pet, today: string): { label: string; value: string }[] {
  return [
    { label: "견종", value: breedName(pet.breed) ?? UNKNOWN },
    { label: "체중", value: pet.weightKg === null ? UNKNOWN : `${pet.weightKg}kg` },
    { label: "나이", value: ageText(pet, today) },
    ...(pet.gender ? [{ label: "성별", value: GENDER[pet.gender] }] : []),
    ...(pet.neuterStatus ? [{ label: "중성화", value: NEUTER[pet.neuterStatus] }] : []),
    { label: "알레르기", value: allergyText(pet) },
  ];
}
