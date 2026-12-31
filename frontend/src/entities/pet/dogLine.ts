/** 3D를 만드는 줄에서 내 강아지의 자리 */
export type DogLine = {
  /** 먼저 만들 강아지 수 */
  ahead: number;
  /** 다 될 때까지 걸릴 어림 시간(초) */
  waitSeconds: number;
};

const FAR = 5; // 앞에 이만큼 넘게 있으면 드물게 물어본다
const ASK_SOON_MS = 1_000;
const ASK_LATER_MS = 3_000;

/** 다음에 물어볼 때까지의 시간. 줄이 길 때 모두가 1초마다 물으면 서버가 그만큼 바빠진다. */
export const askAgainMs = (line: DogLine | null) => (line && line.ahead > FAR ? ASK_LATER_MS : ASK_SOON_MS);

/** 기다리는 사람에게 보여줄 말. 바로 다음 차례이거나 이미 만들고 있으면 null */
export function lineText(line: DogLine | null): string | null {
  if (!line || line.ahead === 0) return null;
  const minutes = Math.ceil(line.waitSeconds / 60);
  return `앞에 ${line.ahead}마리가 있어요 · ${minutes <= 1 ? "1분쯤" : `약 ${minutes}분`} 걸려요`;
}
