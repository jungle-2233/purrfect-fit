import type { DogSize } from "@/components/dog-3d/AnimatedDogViewer";
import type { DogProfile, MockPetProfile } from "@/entities/pet/types";

/**
 * 3D 강아지의 몸 모양에 쓸 치수를 고른다. PetProfileCard와 같은 순서로,
 * 저장한 프로필이 있으면 그 값만 쓰고 없으면 선택된 데모 강아지의 값을 쓴다.
 * 없는 값은 지어내지 않고 null로 둔다.
 */
export function toDogSize(activePet: MockPetProfile | null, savedProfile: DogProfile | null): DogSize {
  if (savedProfile) {
    const { neckCm, chestCm, backCm, weightKg } = savedProfile;
    return { neckCm, chestCm, backCm, weightKg };
  }
  return {
    neckCm: null,
    chestCm: activePet?.chestCm ?? null,
    backCm: activePet?.backLengthCm ?? null,
    weightKg: activePet?.weightKg ?? null,
  };
}
