// 걷는 동안의 옷 모양. 다리를 앞으로 뻗은 때, 몸 밑을 지날 때, 뒤로 민 때의 모양(moves.js)을 다리의 각도에 맞춰 섞는 몫을 정한다.
import { clamp } from "./grid.js";

const MOST = 1.2; // 미리 본 자세보다 다리를 더 뻗었을 때 이만큼까지 따라간다

/**
 * 몸 밑을 지날 때의 모양을 따로 두지 않고 서 있던 모양으로 돌아가게 하면, 한 걸음에 두 번씩 옷이 들렸다 내려앉아 통통 튄다.
 * @param angles 다리마다 앞뒤로 돈 각도(motion.js의 swings). 앞으로 뻗으면 -
 * @param seen 미리 본 자세에서 다리가 돈 각도 { ahead: [앞다리, 뒷다리], under, behind }
 * @param walk 걷는 정도 0~1. 걷기 시작하거나 멈출 때 옷이 서서히 바뀐다
 * @returns 다리마다 세 모양의 몫 { ahead, under, behind }. 더하면 walk이다
 */
export function strideShares(angles, seen, walk) {
  const shares = angles.map((angle, leg) => {
    const [ahead, under, behind] = [seen.ahead, seen.under, seen.behind].map((pair) => pair[leg >> 1]),
      now = walk > 0 ? angle / walk : under, // 걷기 시작할 때는 다리도 덜 뻗는다
      to = now < under ? ahead : behind,
      far = clamp((now - under) / (to - under), 0, MOST) * walk;
    return { ahead: to === ahead ? far : 0, under: walk - far, behind: to === behind ? far : 0 };
  });
  return {
    ahead: shares.map((share) => share.ahead),
    under: shares.map((share) => share.under),
    behind: shares.map((share) => share.behind),
  };
}
