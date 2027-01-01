"use client";

import { useEffect, useRef, useState } from "react";
import { watchCustomDog } from "./customDog";
import type { DogLine } from "./dogLine";
import { imagesOf } from "./images";
import { photoKeyOf } from "./petModel";
import type { DogProfile } from "./types";

/** 만들어 둔 3D를 이만큼 기다려도 못 받으면 만드는 중으로 본다. */
const CHECK_MS = 3_000;

/** 사진으로 만든 이 강아지만의 3D. tries: "다시 시도"를 누른 횟수. 바뀌면 처음부터 다시 물어본다. */
export function useCustomDog(dog: DogProfile | null, tries: number) {
  const [made, setMade] = useState<{ key: string; baseUrl: string; isOld: boolean } | null>(null);
  const [waitingKey, setWaitingKey] = useState<string | null>(null);
  const [ended, setEnded] = useState<{ thisTry: string; failure: string | null } | null>(null);
  const startedTry = useRef(tries); // 프로필만 새로 받아 다시 물을 때는 "다시 시도"로 치지 않는다
  const [place, setPlace] = useState<{ key: string; line: DogLine | null } | null>(null);
  const images = dog ? imagesOf(dog) : [];
  const photoKey = dog ? photoKeyOf(images) : null;
  const key = dog ? `${dog.petId}:${photoKey}` : null;
  const thisTry = `${key}:${tries}`;
  const isMade = made !== null && made.key === key;
  const isLatest = isMade && !made.isOld;

  useEffect(() => {
    if (!dog || key === null || isLatest) return;
    const wait = () => setWaitingKey(key);
    const isRetry = startedTry.current !== tries;
    startedTry.current = tries;
    const end = (failure: string | null) => setEnded({ thisTry, failure });
    const stop = watchCustomDog(dog, (baseUrl, isOld) => setMade({ key, baseUrl, isOld }), wait, end, (line) => setPlace({ key, line }), isRetry);
    const timer = setTimeout(wait, CHECK_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [dog, key, tries, thisTry, isLatest]);

  const isEnded = ended?.thisTry === thisTry;
  const isOpening = images.length > 0 && !isMade && waitingKey !== key && !isEnded;
  return {
    /** 3D가 있는 폴더 주소. 만드는 중이거나 만들지 못했으면 null이다. */
    url: isMade ? made.baseUrl : null,
    /** 전에 만들어 둔 것이 있는지 찾거나 받는 중. 이때 비슷한 강아지를 보여주면 잠깐 비쳤다가 바뀐다. */
    isOpening,
    /** 아직 보여줄 3D가 없고 만들어지기를 기다리는 중. 만들지 못하게 되면 false가 된다. */
    isMaking: images.length > 0 && !isMade && !isOpening && !isEnded,
    /** 보여줄 3D를 만들지 못했으면 그 까닭. 만들고 있거나 만들었으면 null이다. */
    failure: isEnded && !isMade ? ended.failure : null,
    /** 만드는 줄에서 기다리는 중이면 자리. 만들고 있거나 아직 모르면 null이다. */
    line: place?.key === key ? place.line : null,
  };
}
