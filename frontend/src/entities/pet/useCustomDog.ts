"use client";

import { useEffect, useState } from "react";
import { hasCustomDog, watchCustomDog } from "./customDog";
import { imagesOf } from "./images";
import { photoKeyOf } from "./petModel";
import type { DogProfile } from "./types";

/** 만들어 둔 3D를 이만큼 기다려도 못 받으면 비슷한 강아지를 먼저 보여준다. */
const CHECK_MS = 3_000;

/** 사진으로 만든 이 강아지만의 3D. tries: "다시 시도"를 누른 횟수. 바뀌면 처음부터 다시 물어본다. */
export function useCustomDog(dog: DogProfile | null, tries: number) {
  const [made, setMade] = useState<{ key: string; baseUrl: string; isOld: boolean } | null>(null);
  const [waitingKey, setWaitingKey] = useState<string | null>(null);
  const [endedTry, setEndedTry] = useState<string | null>(null);
  const images = dog ? imagesOf(dog) : [];
  const photoKey = dog ? photoKeyOf(images) : null;
  const key = dog ? `${dog.petId}:${photoKey}` : null;
  const thisTry = `${key}:${tries}`;
  const isMade = made !== null && made.key === key;
  const isLatest = isMade && !made.isOld;

  useEffect(() => {
    if (!dog || key === null || isLatest) return;
    const wait = () => setWaitingKey(key);
    const stop = watchCustomDog(dog, (baseUrl, isOld) => setMade({ key, baseUrl, isOld }), wait, () => setEndedTry(thisTry));
    const timer = setTimeout(wait, CHECK_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [dog, key, thisTry, isLatest]);

  const isOpening = dog !== null && photoKey !== null && !isMade && waitingKey !== key && hasCustomDog(dog.petId, photoKey);
  return {
    /** 3D가 있는 폴더 주소. 만드는 중이거나 만들지 못했으면 null이다. */
    url: isMade ? made.baseUrl : null,
    /** 전에 만들어 둔 것을 받는 중. 이때 비슷한 강아지를 보여주면 잠깐 비쳤다가 바뀐다. */
    isOpening,
    /** 아직 보여줄 3D가 없고 만들어지기를 기다리는 중. 만들지 못하게 되면 false가 된다. */
    isMaking: images.length > 0 && !isMade && !isOpening && endedTry !== thisTry,
  };
}
