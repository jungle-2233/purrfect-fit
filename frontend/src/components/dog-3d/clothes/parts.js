// 상품에 적힌 부품을 몸통 옷에 붙인다. 부품은 모두 만들어 둔 옷 겉면 위에 얹으므로 강아지와 사이즈가 달라도 따라간다.
import { makeStraps } from "./buckle.js";
import { makeCords } from "./cords.js";
import { COLS } from "./grid.js";
import { makeFrill } from "./frill.js";
import { makeRing, makeZipper } from "./hardware.js";
import { makeHood } from "./hood.js";
import { makeLapel } from "./lapel.js";
import { lineSeams } from "./lining.js";
import { buttonSpots, pocketPatches, pocketRise, spotsOnPockets } from "./place.js";
import { makeSkirt } from "./skirt.js";
import { makeSurface } from "./surface.js";
import { makeButtons, makePockets } from "./trims.js";
import { makeVelcro } from "./velcro.js";

/**
 * @param parts 상품이나 종류에 적힌 부품. { hood, lapel, skirt, frill, pockets, buttons, zipper, ring, cords, straps, velcro, lining } 가운데 있는 것만 붙인다
 * @param cloth tube.js가 만든 겉면, ring = 목솔기의 자리(칸마다 { s, c, r }), band = 밑단 띠의 높이(등 길이의 몇 배)
 * @returns parts: 그릴 조각들, rims: 부품의 열린 가장자리
 */
export function attachParts(body, parts, cloth, ring, band = 0) {
  const { thick, fabric } = cloth,
    on = { ...cloth, ring, surface: makeSurface(cloth) },
    made = [],
    rims = [];
  const add = ({ parts, rims: more }) => {
    made.push(...parts);
    for (const p of more) rims.push(...p);
  };
  if (parts?.skirt)
    for (let n = parts.skirt.layers ?? 1; n > 0; n--) {
      // 망사 치마처럼 여러 겹이면 겉으로 갈수록 짧고 더 뻗친다
      const { lengthCm, flare = 0.6 } = parts.skirt;
      add(makeSkirt(body, { ...parts.skirt, lengthCm: lengthCm * (0.76 + 0.24 * (n / (parts.skirt.layers ?? 1))), flare: flare * (1.4 - 0.4 * (n / (parts.skirt.layers ?? 1))) }, on));
    }
  const { pockets, buttons } = parts ?? {},
    rise = pockets ? pocketRise(on.surface, pockets, band * cloth.lens[COLS / 2]) : null,
    lifted = { ...pockets, atCm: rise === null ? [] : pockets.atCm.map(([x, y]) => [x, y - rise * 100]) },
    patches = pocketPatches(on.surface, lifted);
  if (pockets) made.push(...makePockets(body, on.surface, fabric, thick, lifted, patches));
  if (buttons) {
    // 주머니 덮개에 단 단추는 주머니를 따라간다. 주머니가 빠지면 같이 빠진다
    const spots =
      buttons.onMm > 0
        ? rise === null
          ? []
          : spotsOnPockets(patches, pockets, buttons)
        : buttons.on === "belly"
            ? buttons.atShare.map(([x, part]) => on.surface.below(x / 100, part * cloth.lens[0])) // 배 쪽은 옷마다 길이가 달라서 목솔기 0 ~ 배 끝 1로 적는다
            : buttons.atCm.map(([x, y]) => on.surface.point(x / 100, y / 100));
    made.push(...makeButtons(body, on.surface, buttonSpots(on.surface, spots, buttons), buttons));
  }
  if (parts?.frill) made.push(...makeFrill(body, parts.frill, on));
  if (parts?.zipper) made.push(...makeZipper(body, on.surface, cloth.lens[COLS / 2], thick, parts.zipper));
  if (parts?.ring) {
    const { atShare, atTurn } = parts.ring, // atShare [옆 cm, 목솔기 0 ~ 밑단 1]. 사이즈마다 길이가 다른 옷에서 자리를 맞춘다
      ring = atTurn ? { ...parts.ring, at: on.surface.seek(parts.ring) } : atShare ? { ...parts.ring, atCm: [atShare[0], atShare[1] * cloth.lens[COLS / 2] * 100] } : parts.ring;
    made.push(...makeRing(body, on.surface, thick, ring));
  }
  if (parts?.lapel) made.push(makeLapel(body, parts.lapel, on));
  if (parts?.hood) add(makeHood(body, parts.hood, on));
  if (parts?.lining) made.push(...lineSeams(body, on, parts.lining));
  if (parts?.velcro) made.push(...makeVelcro(body, on, parts.velcro));
  if (parts?.straps) made.push(...makeStraps(body, on, parts.straps));
  if (parts?.cords) made.push(...makeCords(body, parts.cords, on));
  return { parts: made, rims };
}
