export type Spot = [x: number, y: number];

/** 강아지 화면에 들르지 않고 쇼핑 화면을 이만큼(초) 보면 강아지가 뛰어나온다. 다른 탭을 보는 동안은 세지 않는다. */
export const WAIT_SECONDS = 60;
const KEY = "miss-you-seconds";
const DONE = "done";

/** 이 탭에서 쇼핑 화면을 본 시간(초). 이미 나왔거나 강아지 화면에 들렀으면 null */
export function readWaited(storage: Pick<Storage, "getItem">): number | null {
  const saved = storage.getItem(KEY);
  return saved === DONE ? null : Number(saved) || 0;
}

export const saveWaited = (seconds: number, storage: Pick<Storage, "setItem">) => storage.setItem(KEY, String(seconds));

/** 한 번 나왔거나 강아지 화면에 들렀으면 이 탭에서는 다시 나오지 않는다. */
export const stopWaiting = (storage: Pick<Storage, "setItem">) => storage.setItem(KEY, DONE);

/** 화면에서 강아지 길이(px). 상품을 가리지 않을 만큼 작게 */
export const dogLength = (width: number) => Math.round(Math.min(190, Math.max(116, width * 0.095)));

/**
 * 왼쪽 밖에서 나와 화면 가운데를 지나 버튼 옆까지 가는 길. 마지막 점은 뛰어들 버튼의 가운데다.
 * 좁은 화면에서는 버튼을 지나쳤다가 돌아오지 않게 가운데 점을 뺀다.
 */
export function pathTo(button: Spot, length: number, width: number, height: number): Spot[] {
  const [x, y] = button;
  const before: Spot = [x - length * 1.15, y - length * 0.55];
  const middle: Spot[] = [[0.2, 0.755], [0.42, 0.735], [0.6, 0.73], [0.74, 0.76]];
  return [
    [-length, height * 0.785],
    ...middle.map(([a, b]): Spot => [a * width, b * height]).filter(([a]) => a < before[0] - length * 0.7),
    before,
    button,
  ];
}
