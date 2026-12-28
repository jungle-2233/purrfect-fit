"use client";

import { useEffect, useState } from "react";
import { hasCustomDog, watchCustomDog } from "./customDog";
import { imagesOf } from "./images";
import { photoKeyOf } from "./petModel";
import type { DogProfile } from "./types";

/** 만들어 둔 3D를 이만큼 기다려도 못 받으면 비슷한 강아지를 먼저 보여준다. */
const CHECK_MS = 3_000;

/**
 * 사진으로 만든 이 강아지만의 3D.
 * canStart: 사진 읽기(비슷한 강아지 고르기)와 겹치면 둘 다 느려져서, 그쪽이 끝난 뒤에 시작한다.
 */
export function useCustomDog(dog: DogProfile | null, canStart: boolean) {
  const [made, setMade] = useState<{ key: string; baseUrl: string } | null>(null);
  const [waitingKey, setWaitingKey] = useState<string | null>(null);
  const photoKey = dog ? photoKeyOf(imagesOf(dog)) : null;
  const key = dog ? `${dog.petId}:${photoKey}` : null;
  const isMade = made !== null && made.key === key;

  useEffect(() => {
    if (!dog || key === null || !canStart || isMade) return;
    const wait = () => setWaitingKey(key);
    const stop = watchCustomDog(dog, (baseUrl) => setMade({ key, baseUrl }), wait);
    const timer = setTimeout(wait, CHECK_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [dog, key, canStart, isMade]);

  return {
    /** 3D가 있는 폴더 주소. 만드는 중이거나 만들지 못했으면 null이다. */
    url: isMade ? made.baseUrl : null,
    /** 전에 만들어 둔 것을 받는 중. 이때 비슷한 강아지를 보여주면 잠깐 비쳤다가 바뀐다. */
    isOpening: dog !== null && photoKey !== null && canStart && !isMade && waitingKey !== key && hasCustomDog(dog.petId, photoKey),
  };
}
