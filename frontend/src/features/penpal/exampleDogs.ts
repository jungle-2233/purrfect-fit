import type { PenpalState } from "./types";

/** API가 생기기 전에 화면을 보려고 넣은 예시 상대. api.ts만 쓴다. 뽑는 차례대로 나온다. */
export const EXAMPLE_DRAWS: NonNullable<PenpalState["drawn"]>[] = [
  { dog: { petId: "example-dubu", name: "두부", breed: "poodle", ageMonths: 50, weightBandKg: 4, imageUrl: "/groom/bear.webp" }, reason: "weight" },
  { dog: { petId: "example-gureum", name: "구름", breed: "maltese", ageMonths: 27, weightBandKg: 3, imageUrl: "/groom/baby.webp" }, reason: "breed" },
  { dog: { petId: "example-bori", name: "보리", breed: "bichon", ageMonths: 8, weightBandKg: 5, imageUrl: "/groom/bob.webp" }, reason: "weight" },
  { dog: { petId: "example-moka", name: "모카", breed: "poodle", ageMonths: 86, weightBandKg: 7, imageUrl: "/groom/poodle.webp" }, reason: "random" },
];
