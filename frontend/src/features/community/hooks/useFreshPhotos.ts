import { useRef } from "react";

const WAIT_MS = 60_000;

/** 사진 주소는 15분 뒤에 열리지 않는다. 안 열리는 사진이 있으면 refresh로 주소를 새로 받는다. onErrorCapture에 넣는다. */
export function useFreshPhotos(refresh: () => Promise<void>) {
  const last = useRef(-WAIT_MS);
  return () => {
    const now = performance.now();
    if (now - last.current < WAIT_MS) return; // 지워진 사진 때문에 끝없이 부르지 않는다
    last.current = now;
    refresh().catch((error: unknown) => console.error("사진 주소를 새로 받지 못했어요.", error));
  };
}
