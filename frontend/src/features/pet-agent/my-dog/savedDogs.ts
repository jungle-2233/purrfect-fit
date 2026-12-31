import { modelUrlOf } from "@/entities/pet/coatModels";
import { findCustomDogUrl } from "@/entities/pet/customDog";
import type { DogLook } from "@/entities/pet/dogLook";
import { imagesOf } from "@/entities/pet/images";
import { fetchPetModel, photoKeyOf } from "@/entities/pet/petModel";
import type { DogProfile } from "@/entities/pet/types";
import { toStageLook } from "./stageLook";

const DEFAULT_DOG = "curly-white"; // 사진이 없으면 나오는 강아지(components/PetStage.tsx)

/**
 * 내 옷장에 나올 3D 강아지. 이미 만들어 둔 것만 찾아보고 새로 만들지는 않는다. 앞의 것이 아직 덜 됐으면 다음 것이 나온다.
 * 사진을 읽는 중이면 어떤 강아지가 나올지 몰라 비어 있다.
 */
export async function savedDogs(dog: DogProfile): Promise<{ baseUrl: string; look: DogLook | null }[]> {
  const images = imagesOf(dog);
  if (!images.length) return [{ baseUrl: modelUrlOf(DEFAULT_DOG), look: null }];
  const customUrl = await findCustomDogUrl(dog.petId, photoKeyOf(images));
  const model = await fetchPetModel(dog.petId);
  const custom = customUrl ? [{ baseUrl: customUrl, look: null }] : [];
  if (!model?.baseModel || !model.look) return custom;
  return [...custom, { baseUrl: modelUrlOf(model.baseModel), look: toStageLook(model.baseModel, model.look) }];
}
