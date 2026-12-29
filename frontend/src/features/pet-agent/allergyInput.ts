import type { AllergyStatus, DogProfile, DogProfileInput } from "@/entities/pet/types";

/** 저장하기 직전에 읽은 프로필에 알레르기만 넣는다. 그 사이 다른 곳에서 등록했으면 덮어쓰지 않도록 null을 돌려준다. */
export function withAllergy(latest: DogProfile, allergyStatus: AllergyStatus, names: string[]): DogProfileInput | null {
  if (latest.allergyStatus !== "unknown") return null;
  // 원료 코드는 서버가 이름으로 찾는다.
  const allergies = allergyStatus === "has" ? names.map((name) => ({ code: null, name })) : [];
  return { ...latest, allergyStatus, allergies };
}
