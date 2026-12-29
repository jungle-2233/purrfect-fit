import type { DogProfile } from "@/entities/pet/types";
import { fetchSizeVerdict, type ProductSizeVerdict } from "@/entities/product/sizeVerdict";

/** 판정에 쓰는 강아지의 값 */
type Dog = Pick<DogProfile, "petId" | "neckCm" | "chestCm" | "backCm" | "weightKg" | "breed">;

const received = new Map<string, ProductSizeVerdict>();
const keyOf = ({ petId, neckCm, chestCm, backCm, weightKg, breed }: Dog, productId: string) =>
  [petId, neckCm, chestCm, backCm, weightKg, breed, productId].join("/");

/** 사이즈 판정을 새로 받는다. 못 받으면 앞서 받아 둔 판정이고, 그것도 없으면 null */
export async function askVerdict(dog: Dog, productId: string): Promise<ProductSizeVerdict | null> {
  const key = keyOf(dog, productId);
  try {
    const verdict = await fetchSizeVerdict(dog.petId, productId);
    received.set(key, verdict);
    return verdict;
  } catch {
    return received.get(key) ?? null;
  }
}

/** 이 강아지의 지금 치수로 앞서 받아 둔 판정. 없으면 undefined */
export const lastVerdict = (dog: Dog, productId: string) => received.get(keyOf(dog, productId));
