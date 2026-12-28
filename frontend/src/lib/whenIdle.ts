const WAIT_MS = 3_000; // 화면이 계속 바빠도 이보다 오래 기다리지 않는다
const PAUSE_MS = 1_500; // 한가한 때를 알려 주지 않는 브라우저(사파리)에서 쉬는 시간

/** 화면을 다 받고 한가해지면 한 번 부른다. 돌려주는 함수를 부르면 그만둔다. */
export function whenIdle(callback: () => void): () => void {
  let cancel = () => window.removeEventListener("load", begin);
  function begin() {
    if ("requestIdleCallback" in window) {
      const id = requestIdleCallback(callback, { timeout: WAIT_MS });
      cancel = () => cancelIdleCallback(id);
    } else {
      const id = setTimeout(callback, PAUSE_MS);
      cancel = () => clearTimeout(id);
    }
  }
  if (document.readyState === "complete") begin();
  else window.addEventListener("load", begin, { once: true });
  return () => cancel();
}
