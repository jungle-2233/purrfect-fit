import { useEffect, useState } from "react";
import { fetchDogSticker } from "./dogSticker";
import { imagesOf } from "./images";
import type { DogProfile } from "./types";

/** 3D를 만드는 동안 보여줄 오려 낸 사진. isNeeded가 된 뒤에 받는다. 받는 중이면 undefined, 만들지 못했으면 null */
export function useDogSticker(dog: DogProfile | null, isNeeded: boolean): string | null | undefined {
  const [made, setMade] = useState<{ dog: DogProfile; picture: string | null } | null>(null);

  useEffect(() => {
    if (!dog || !isNeeded) return;
    let ignore = false;
    void fetchDogSticker(imagesOf(dog)).then((picture) => {
      if (!ignore) setMade({ dog, picture });
    });
    return () => {
      ignore = true;
    };
  }, [dog, isNeeded]);

  return made !== null && made.dog === dog ? made.picture : undefined;
}
