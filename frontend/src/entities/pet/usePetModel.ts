"use client";

import { useEffect, useState } from "react";
import { fetchDogProfile } from "./api";
import { imagesOf, imageUrlOf } from "./images";
import { removeOldPetModel, retryPetModel, watchPetModel, type PetModel } from "./petModel";
import { needsNewPhoto } from "./petModelText";
import { useCustomDog } from "./useCustomDog";
import { useDogProfile } from "./useDogProfile";
import { useDogSticker } from "./useDogSticker";

/** 로그인한 회원의 강아지의 3D 정보. 로그인하지 않았거나 강아지가 없으면 model은 null이다. */
export function usePetModel() {
  const profile = useDogProfile();
  const dog = profile.status === "ready" ? profile.dog : null;
  const petId = dog?.petId ?? null;
  const [tries, setTries] = useState(0);
  const [loaded, setLoaded] = useState<{ petId: string; model: PetModel | null } | null>(null);

  useEffect(removeOldPetModel, []);

  useEffect(() => watchPetModel(dog, (petId, model) => setLoaded({ petId, model })), [dog]);

  async function retry() {
    if (petId === null) return;
    setTries((count) => count + 1);
    try {
      const latest = await fetchDogProfile(); // 다른 탭에서 사진을 바꿨을 수 있다
      if (latest?.petId === petId && loaded?.model?.status === "failed") await retryPetModel(petId, imagesOf(latest));
    } catch (error) {
      console.error("3D를 다시 만들지 못했어요.", error);
    }
  }

  // 강아지가 바뀐 직후에는 loaded가 앞 강아지의 것이라 쓰지 않는다.
  const isLoaded = loaded !== null && loaded.petId === petId;
  const custom = useCustomDog(dog, tries);
  const { failure } = custom;
  const sticker = useDogSticker(dog, custom.isMaking || (failure !== null && !needsNewPhoto(failure)), tries);
  const images = dog ? imagesOf(dog) : [];
  return {
    isLoading: profile.status === "loading" || (petId !== null && !isLoaded) || custom.isOpening,
    model: isLoaded ? loaded.model : null,
    /** 사진으로 만든 이 강아지만의 3D. 있으면 model의 비슷한 강아지 대신 보여준다. */
    customUrl: custom.url,
    /** customUrl을 만들기를 기다리는 중 */
    isMakingCustom: custom.isMaking,
    /** customUrl을 만들지 못했으면 그 까닭. 이때는 model의 비슷한 강아지가 아니라 사진(sticker, photo)을 보여준다. */
    failure,
    /** 기다리는 사람이 많으면 앞에 몇 마리가 있는지 */
    line: custom.line,
    /** 기다리는 동안과 만들지 못했을 때 보여줄, 사진에서 오려 낸 강아지. 받는 중이면 undefined, 없으면 null. 다 만든 뒤에도 남아 있다. */
    sticker,
    /** 올린 사진. 오려 낸 것이 없을 때 보여준다. 사진이 없으면 null */
    photo: imageUrlOf(images, "front") ?? images[0]?.imageUrl ?? null,
    retry,
  };
}
