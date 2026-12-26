// 부품을 붙일 자리가 옷 위에 있는지 본다. 자리는 보통 길이의 옷을 보고 적은 cm라서, 짧은 옷에서는 밑단을 넘을 수 있다.
const HEM = 0.002; // 밑단에서 이만큼(m)은 떨어져야 걸리지 않는다
const STEP = 0.001; // 주머니를 올려 보는 간격(m)
const PAST = 0.02; // 밑단을 벗어난 자리가 앞다리 구멍에 걸리면 이만큼(m)까지만 더 올려 본다
export const FLAP_WIDER = 1.06; // 덮개는 주머니보다 이만큼 넓고
export const FLAP_OVER = 0.002; // 주머니 위로 이만큼(m) 올라온다
const EDGE = [-1, -0.5, 0, 0.5, 1]; // 주머니 테두리에서 확인할 자리

/**
 * 밑단을 넘거나 밑단에 걸리지 않는 단추의 자리만 남긴다.
 * @param spots 단추 가운데의 자리(surface.js의 point)
 */
export function buttonSpots(surface, spots, { widthCm = 1.3 }) {
  const r = widthCm / 200;
  return spots.filter((spot) => {
    const on = surface.patch(spot, r, r);
    return [-r, 0, r].every((dx) => surface.room(on(dx, r)) >= HEM);
  });
}

/** 주머니마다 놓일 천 조각(surface.js의 patch). 덮개까지 들어가게 조금 넓게 잡는다 */
export function pocketPatches(surface, { atCm, widthCm, heightCm }) {
  return atCm.map(([x, y]) =>
    surface.patch(surface.point(x / 100, y / 100), (widthCm / 200) * FLAP_WIDER, heightCm / 200 + FLAP_OVER),
  );
}

/** 주머니 덮개에 단 단추의 자리. 가장 가까운 주머니의 천 조각 위에서 잰다 */
export function spotsOnPockets(patches, pockets, { atCm }) {
  return atCm.map(([x, y]) => {
    const away = pockets.atCm.map(([px, py]) => Math.hypot(x - px, y - py)),
      near = away.indexOf(Math.min(...away)),
      [px, py] = pockets.atCm[near];
    return patches[near]((x - px) / 100, (y - py) / 100);
  });
}

/**
 * 주머니가 밑단을 넘으면 다 들어가는 자리까지 위로 올린다. 왼쪽과 오른쪽이 어긋나지 않게 모두 같이 올린다.
 * 밑단을 벗어난 첫 자리가 구멍에 걸리면 PAST까지 더 올려 보고, 들어가는 첫 자리를 쓴다.
 * @param band 밑단 띠의 높이(m). 올린 주머니는 띠에도 걸치지 않게 한다
 * @returns 올릴 거리(m). 0이면 적힌 자리 그대로. 더 올려도 앞다리 구멍이나 목솔기에 걸리면 null
 */
export function pocketRise(surface, pockets, band = 0) {
  const { atCm, widthCm, heightCm, flapCm = 0 } = pockets,
    w = (widthCm / 200) * (flapCm ? FLAP_WIDER : 1),
    h = heightCm / 200,
    /** up(m)만큼 올린 주머니들의 테두리와 안쪽 자리 */
    spotsAt = (up) =>
      pocketPatches(surface, { ...pockets, atCm: atCm.map(([x, y]) => [x, y - up * 100]) }).flatMap((on) =>
        EDGE.flatMap((k) => EDGE.map((v) => on(k * w, v * h))),
      ),
    clear = (spots, gap) => spots.every((spot) => surface.room(spot) >= gap);
  if (clear(spotsAt(0), 0)) return 0;
  let most = Math.min(...atCm.map(([, y]) => y / 100 - h)),
    isPastHem = false;
  for (let up = STEP; up <= most; up += STEP) {
    const spots = spotsAt(up);
    if (!clear(spots, band + HEM)) continue;
    if (spots.every(surface.covers)) return up;
    if (!isPastHem) most = Math.min(most, up + PAST);
    isPastHem = true;
  }
  return null;
}
