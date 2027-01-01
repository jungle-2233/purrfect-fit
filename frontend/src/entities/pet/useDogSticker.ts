import { useEffect, useState } from "react";
import { watchDogSticker } from "./dogSticker";
import { imagesOf } from "./images";
import type { DogProfile } from "./types";

/** 3D를 만드는 동안과 만들지 못했을 때 보여줄 오려 낸 사진. isNeeded가 된 뒤에 받고, tries가 바뀌면 못 받은 것을 다시 받는다. 받는 중이면 undefined, 만들지 못했으면 null */
export function useDogSticker(dog: DogProfile | null, isNeeded: boolean, tries: number): string | null | undefined {
  const [made, setMade] = useState<{ dog: DogProfile; picture: string | null } | null>(null);

  useEffect(() => {
    if (!dog || !isNeeded) return;
    return watchDogSticker(imagesOf(dog), (picture) => setMade({ dog, picture }));
  }, [dog, isNeeded, tries]);

  return made !== null && made.dog === dog ? made.picture : undefined;
}
