import { useEffect, useState } from "react";

const QUIET_MS = 10_000; // 이만큼 아무것도 안 하면 쉬는 것으로 본다
const SIGNS = ["pointerdown", "pointermove", "keydown", "wheel"] as const;

/**
 * 사용자가 화면을 가만히 두고 있는지. 처음에는 true이고, 누르거나 글쇠를 치면 false가 됐다가 한동안 아무것도 안 하면 다시 true가 된다.
 * 마우스만 움직인 것으로는 false가 되지 않지만, 이미 쓰는 중이면 쉬는 것으로 보지 않는다.
 */
export function useQuiet(): boolean {
  const [isQuiet, setIsQuiet] = useState(true);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onSign = ({ type }: Event) => {
      if (!timer && type !== "pointerdown" && type !== "keydown") return;
      clearTimeout(timer);
      setIsQuiet(false);
      timer = setTimeout(() => {
        timer = undefined;
        setIsQuiet(true);
      }, QUIET_MS);
    };
    for (const sign of SIGNS) window.addEventListener(sign, onSign, { capture: true, passive: true });
    return () => {
      clearTimeout(timer);
      for (const sign of SIGNS) window.removeEventListener(sign, onSign, { capture: true });
    };
  }, []);

  return isQuiet;
}
