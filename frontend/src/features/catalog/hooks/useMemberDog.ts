import { breedName } from "@/entities/pet/breeds";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMockSession } from "@/entities/session/useMockSession";
import type { MemberDog } from "../types";

function toMemberDog(dog: DogProfile): MemberDog {
  return {
    ...dog,
    breed: breedName(dog.breed),
    allergies: dog.allergies.map(({ name }) => name),
    unlistedAllergies: dog.allergies.filter(({ code }) => code === null).map(({ name }) => name),
  };
}

/** 로그인했을 때만 아이 프로필을 준다. 로그인하지 않았으면 dog는 null이다. */
export function useMemberDog() {
  const { session } = useMockSession();
  const profile = useDogProfile();
  const loggedIn = session !== null;
  if (!loggedIn) return { loggedIn, profile: { status: "ready" as const, dog: null } };
  if (profile.status !== "ready") return { loggedIn, profile };
  return { loggedIn, profile: { status: "ready" as const, dog: profile.dog && toMemberDog(profile.dog) } };
}
