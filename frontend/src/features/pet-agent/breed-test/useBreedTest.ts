import { useState } from "react";
import type { DogSize } from "@/components/dog-3d/AnimatedDogViewer";
import { DEFAULT_BREED_ID } from "./breedDogs";

/** 치수를 비워 두면 강아지 파일에 적힌 그 품종의 보통 크기로 나온다. */
const BREED_USUAL_SIZE: DogSize = { neckCm: null, chestCm: null, backCm: null, weightKg: null };

/** 고른 품종의 3D 파일 주소와 치수. 고르기 전에는 원래 강아지를 그대로 돌려준다. */
export function useBreedTest(dogUrl: string, dogSize: DogSize) {
  const [breedId, setBreedId] = useState(DEFAULT_BREED_ID);
  const [usual, setUsual] = useState<{ breedId: string; cm: DogSize | null } | null>(null);
  const picked = breedId !== DEFAULT_BREED_ID;
  return {
    breedId,
    setBreedId,
    baseUrl: picked ? `/breed-test/${breedId}/` : dogUrl,
    size: picked ? BREED_USUAL_SIZE : dogSize,
    /** 옷 사이즈와 비교할 치수. 품종 강아지는 파일을 다 불러와야 안다. */
    measured: picked ? (usual?.breedId === breedId ? usual.cm : null) : dogSize,
    isBreedAverage: picked,
    onUsualSize: (cm: DogSize | null) => setUsual({ breedId, cm }),
  };
}
