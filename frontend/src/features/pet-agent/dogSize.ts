import type { DogSize } from "@/components/dog-3d/AnimatedDogViewer";
import type { DogProfile } from "@/entities/pet/types";

/**
 * 3D 강아지의 몸 모양에 쓸 치수를 고른다. 없는 값은 null로 둔다.
 */
export function toDogSize(pet: DogProfile | null): DogSize {
  return {
    neckCm: pet?.neckCm ?? null,
    chestCm: pet?.chestCm ?? null,
    backCm: pet?.backCm ?? null,
    weightKg: pet?.weightKg ?? null,
  };
}
