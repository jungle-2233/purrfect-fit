import { useEffect, useRef, useState } from "react";
import { useShownStage } from "@/components/dog-3d/shownStage";

interface Debut {
  /** 사진으로 3D를 만들기를 기다리는 중인지 */
  isMaking: boolean;
  /** 3D 강아지가 화면에 나올 준비가 됐는지 */
  ready: boolean;
  /** 기다리는 동안 돌던 사진 */
  sticker: string | null | undefined;
  still: boolean;
}

/** 이 화면에서 3D를 만드는 걸 기다렸으면, 다 됐을 때 강아지가 돌던 사진을 뛰어넘으며 나온다. */
export function useDebut({ isMaking, ready, sticker, still }: Debut) {
  const { stage } = useShownStage();
  const [isDebut, setIsDebut] = useState(false);
  if (isMaking && !isDebut) setIsDebut(true);
  /** 사진이 지금까지 돈 바퀴 수. 뛰어넘는 장면이 이 모습에서 이어진다. */
  const turnRef = useRef(() => 0);
  const isLanding = isDebut && !isMaking && ready;

  useEffect(() => {
    if (!isLanding || !stage) return;
    let stopped = false;
    const done = () => !stopped && setIsDebut(false); // 돌던 사진은 뛰어넘는 장면의 사진이 이어받는다
    void (sticker && !still ? stage.enter(sticker, turnRef.current()) : Promise.resolve()).then(done, done);
    return () => {
      stopped = true;
    };
  }, [isLanding, stage, sticker, still]);

  return { isDebut, turnRef };
}
