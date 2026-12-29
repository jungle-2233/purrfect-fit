import { breedName } from "./breeds";
import type { DogProfile } from "./types";

/** 화면과 판정에 쓰는 강아지. 견종과 알레르기를 코드 대신 이름으로 갖는다. */
export type MemberDog = Omit<DogProfile, "allergies"> & {
  allergies: string[];
  unlistedAllergies: string[]; // 원료 코드가 없어 아직 비교하지 못하는 알레르기
};

export function toMemberDog(dog: DogProfile): MemberDog {
  return {
    ...dog,
    breed: breedName(dog.breed),
    allergies: dog.allergies.map(({ name }) => name),
    unlistedAllergies: dog.allergies.filter(({ code }) => code === null).map(({ name }) => name),
  };
}
