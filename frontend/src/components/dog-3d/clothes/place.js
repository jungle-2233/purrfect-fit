// 부품을 붙일 자리가 옷 위에 있는지 본다. 자리는 보통 길이의 옷을 보고 적은 cm라서, 짧은 옷에서는 밑단을 넘을 수 있다.
const HEM = 0.002; // 밑단에서 이만큼(m)은 떨어져야 걸리지 않는다
const STEP = 0.001; // 주머니를 올려 보는 간격(m)
const PAST = 0.02; // 밑단을 벗어난 자리가 앞다리 구멍에 걸리면 이만큼(m)까지만 더 올려 본다
const EDGE = [-1, -0.5, 0, 0.5, 1]; // 주머니 테두리에서 확인할 자리

/** 밑단을 넘거나 밑단에 걸리지 않는 단추의 자리만 남긴다. */
export function buttonSpots(surface, { atCm, widthCm = 1.3 }) {
  const r = widthCm / 200;
  return atCm.filter(([x, y]) => {
    const [side, low] = [x / 100, y / 100 + r];
    return [-r, 0, r].every((dx) => surface.room(side + dx, low) >= HEM);
  });
}

/**
 * 주머니가 밑단을 넘으면 다 들어가는 자리까지 위로 올린다. 왼쪽과 오른쪽이 어긋나지 않게 모두 같이 올린다.
 * 밑단을 벗어난 첫 자리가 구멍에 걸리면 PAST까지 더 올려 보고, 들어가는 첫 자리를 쓴다.
 * @param band 밑단 띠의 높이(m). 올린 주머니는 띠에도 걸치지 않게 한다
 * @returns 올릴 거리(m). 0이면 적힌 자리 그대로. 더 올려도 앞다리 구멍이나 목솔기에 걸리면 null
 */
export function pocketRise(surface, { atCm, widthCm, heightCm, flapCm = 0 }, band = 0) {
  const w = (widthCm / 200) * (flapCm ? 1.06 : 1), // 덮개는 주머니보다 조금 넓다
    h = heightCm / 200,
    spots = atCm.map(([x, y]) => [x / 100, y / 100]),
    clear = (up, gap) =>
      spots.every(([x, y]) => EDGE.every((k) => surface.room(x + k * w, y - up + h) >= gap)),
    onCloth = (up) =>
      spots.every(([x, y]) => EDGE.every((k) => EDGE.every((v) => surface.covers(x + k * w, y - up + v * h))));
  if (clear(0, 0)) return 0;
  let most = Math.min(...spots.map(([, y]) => y - h)),
    isPastHem = false;
  for (let up = STEP; up <= most; up += STEP) {
    if (!clear(up, band + HEM)) continue;
    if (onCloth(up)) return up;
    if (!isPastHem) most = Math.min(most, up + PAST);
    isPastHem = true;
  }
  return null;
}
