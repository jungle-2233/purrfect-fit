import { breedName } from "@/entities/pet/breeds";
import type { DogProfile } from "@/entities/pet/types";
import { monthsOn } from "@/lib/date";
import { withParticle } from "@/lib/particle";
import type { DrawReason, PenpalDog } from "./types";

export const LETTER_MAX = 500;

/** 첫 편지를 쓸 때 고르는 질문 카드 */
export const QUESTIONS = ["산책할 때 꼭 챙기는 것은?", "제일 좋아하는 간식은?", "겨울옷은 어떻게 고르세요?"];

/** 내 강아지가 상대에게 보이는 모습. 서버가 상대의 강아지를 보낼 때와 같은 모양이다. */
export function toPenpalDog(dog: DogProfile, today: string): PenpalDog {
  return {
    petId: dog.petId,
    name: dog.name,
    breed: dog.breed,
    ageMonths: dog.birthDate === null ? null : monthsOn(dog.birthDate, today),
    weightBandKg: dog.weightKg === null ? null : Math.floor(dog.weightKg),
    imageUrl: dog.photoUrl,
  };
}

/** 예: "말티즈 · 3살 · 4kg대". 모르는 값은 뺀다. */
export function dogFacts({ breed, ageMonths, weightBandKg }: PenpalDog): string {
  const age = ageMonths !== null && (ageMonths < 12 ? `${ageMonths}개월` : `${Math.floor(ageMonths / 12)}살`);
  const weight = weightBandKg !== null && (weightBandKg < 1 ? "1kg 미만" : `${weightBandKg}kg대`);
  return [breedName(breed), age, weight].filter(Boolean).join(" · ");
}

export function reasonText(reason: DrawReason, myName: string): string {
  const mine = withParticle(myName, "과", "와");
  if (reason === "breed") return `${mine} 견종이 같아요.`;
  if (reason === "weight") return `${mine} 몸무게가 비슷해요.`;
  return "새로운 친구를 골라 봤어요.";
}

/** 예: 10080 → "7일", 10 → "10분" */
export function limitText(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440}일`;
  return minutes % 60 === 0 ? `${minutes / 60}시간` : `${minutes}분`;
}
