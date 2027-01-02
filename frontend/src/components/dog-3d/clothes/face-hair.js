// 모자를 머리에 쓴 옷에서 얼굴 털이 모자 위로 넘어오는 길이를 정한다.
// 화면에서 털과 모자의 깊이를 견줘 가리면, 고개가 조금만 움직여도 한 올씩 보였다 안 보였다 해서 지직거린다. 그래서 옷을 만들 때 한 번만 자른다.
import { clamp, mix, smooth } from "./grid.js";
import { cut } from "./hair-moves.js";
import { minus, unit } from "./surface.js";
import { BROW, CHIN } from "./worn-hood.js";

const HEART = [0, 0.33, 0.165]; // 원래 모형에서 머리 가운데. 털에서 이쪽을 보아 모자가 있으면 모자 위에 놓인 털이다
const AHEAD = 0.006; // 얼굴 둘레보다 이만큼(m) 넘게 앞에 있는 점 밑에는 모자가 없다
const OVER = [0.002, 0.007]; // 볼의 털이 모자 가장자리를 덮는 길이(m)
const BARE = [0.315, 0.345]; // 원래 모형에서 이 높이 사이에서 덮는 길이가 줄어, 눈 위의 이마 털은 모자를 덮지 않는다
const DEEP = 0.005; // 얼굴 둘레보다 이만큼(m) 넘게 뒤에 있는 뿌리는 모자 속에 있다
const FINE = 4; // 털이 모자에 올라서는 자리를 찾을 때 점 사이를 나누는 수

/**
 * @returns {
 *   over(털의 점들 P, 점의 수 K, 원래 모형에서 뿌리의 높이, 길이, 털마다 다른 값 0~1) => 잘리는 정도(0~255)
 *   within(뿌리) => 모자 속 깊이 있는 뿌리인지. 그런 털은 어떤 자세에서도 안 보인다
 * }
 */
export function faceHair(body, grid) {
  const [brow, chin, heart] = [BROW, CHIN, HEART].map((p) => body.at(p)),
    up = unit(minus(brow, chin)),
    front = [0, -up[2], up[1]].map((v, _, all) => (all[2] < 0 ? -v : v)), // 얼굴 둘레가 보는 쪽
    ahead = AHEAD * body.scale;
  /** 얼굴 둘레에서 앞으로 나온 거리 */
  const forward = (y, z) => (y - brow[1]) * front[1] + (z - brow[2]) * front[2];
  /** 모자 위에 놓인 점인지. 턱보다 아래로 늘어진 수염은 모자 앞에 그대로 둔다 */
  const onHood = (x, y, z) =>
    y > chin[1] &&
    forward(y, z) < ahead &&
    grid.cross(x, y, z, heart[0], heart[1], heart[2]) >= 0 &&
    !grid.hit.out;
  const within = ([x, y, z]) => {
    if (forward(y, z) > -DEEP * body.scale) return false;
    return grid.cross(x, y, z, 3 * x - 2 * heart[0], 3 * y - 2 * heart[1], 3 * z - 2 * heart[2]) >= 0;
  };
  const over = (P, K, height, len, pick) => {
    for (let k = 1; k < K; k++) {
      const o = k * 3;
      if (within(P.subarray(o, o + 3))) return cut(k / (K - 1)); // 모자 속으로 들어간 털끝은 고개를 기울이면 처져서 모자를 뚫고 나온다
      if (!onHood(P[o], P[o + 1], P[o + 2])) continue;
      let n = 1;
      while (n < FINE && !onHood(...[0, 1, 2].map((a) => mix(P[o - 3 + a], P[o + a], n / FINE)))) n++;
      const past = mix(...OVER, pick) * (1 - smooth(...BARE, height)) * body.scale;
      return cut(clamp((k - 1 + (n - 1) / FINE) / (K - 1) + past / len, 0, 1));
    }
    return 0;
  };
  return { over, within };
}
