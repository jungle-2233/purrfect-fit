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
import { makePlush, surfaceSeat } from "./plush.js";
import { makeRaised } from "./raised.js";
import { makeSkirt } from "./skirt.js";
import { makeSurface } from "./surface.js";
import { makeButtons, makePockets } from "./trims.js";
import { makeVelcro } from "./velcro.js";
import { makeWornHood } from "./worn-hood.js";

/**
 * @param parts 상품이나 종류에 적힌 부품. { hood, lapel, skirt, frill, pockets, buttons, zipper, ring, cords, straps, velcro, lining, raised, plush } 가운데 있는 것만 붙인다
 * @param cloth tube.js가 만든 겉면, neck = 세운 목의 겉면(없으면 null), ring = 목솔기의 자리(칸마다 { s, c, r }), band = 밑단 띠의 높이(등 길이의 몇 배)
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
        : buttons.atShare
            ? buttons.atShare.map(([x, part]) => (buttons.on === "belly" ? on.surface.below(x / 100, part * cloth.lens[0]) : on.surface.point(x / 100, part * cloth.lens[COLS / 2]))) // 옷마다 길이가 달라서 목솔기 0 ~ 밑단 1로 적는다
            : buttons.atCm.map(([x, y]) => on.surface.point(x / 100, y / 100));
    made.push(...makeButtons(body, on.surface, buttonSpots(on.surface, spots, buttons), buttons));
  }
  const neck = cloth.neckCloth && makeSurface(cloth.neckCloth);
  if (parts?.frill) made.push(...makeFrill(body, parts.frill, { ...on, neck }));
  if (parts?.zipper) {
    const { zipper } = parts,
      tall = neck && zipper.neck; // 세운 목 끝까지 올라가는 지퍼. 손잡이는 맨 위에 하나만 단다
    made.push(...makeZipper(body, on.surface, cloth.lens[zipper.on === "belly" ? 0 : COLS / 2], thick, tall ? { ...zipper, fromCm: 0 } : zipper, !tall));
    if (tall) made.push(...makeZipper(body, neck, cloth.neckCloth.lens[0], thick, zipper));
  }
  if (parts?.ring) {
    const { atShare, atTurn } = parts.ring, // atShare [옆 cm, 목솔기 0 ~ 밑단 1]. 사이즈마다 길이가 다른 옷에서 자리를 맞춘다
      ring = atTurn ? { ...parts.ring, at: on.surface.seek(parts.ring) } : atShare ? { ...parts.ring, atCm: [atShare[0], atShare[1] * cloth.lens[COLS / 2] * 100] } : parts.ring;
    made.push(...makeRing(body, on.surface, thick, ring));
  }
  if (parts?.raised) made.push(...makeRaised(body, { ...on, neck, neckShare: fabric.neckWide / cloth.wants[0] / 100, picture: pictureOn(fabric, cloth, neck) }, parts.raised));
  if (parts?.plush) made.push(...makePlush(body, parts.plush, surfaceSeat(on.surface), fabric));
  if (parts?.lapel) made.push(makeLapel(body, parts.lapel, on));
  if (parts?.hood) add((parts.hood.worn ? makeWornHood : makeHood)(body, parts.hood, on));
  if (parts?.lining) made.push(...lineSeams(body, on, parts.lining));
  if (parts?.velcro) made.push(...makeVelcro(body, on, parts.velcro));
  if (parts?.straps) made.push(...makeStraps(body, on, parts.straps));
  if (parts?.cords) made.push(...makeCords(body, parts.cords, on));
  return { parts: made, rims };
}

/** (겉면, 자리) => 그 자리에 보이는 무늬 그림의 [u, v] */
function pictureOn(fabric, { wants, rows, lens }, neck) {
  return (surface, [c, y]) => {
    const [turn, part] = surface.turnOf([c, y]),
      wide = (row) => turn * wants[row] * 50;
    if (surface === neck) return [fabric.back(wide(0), 0)[0], 1 - fabric.collar(1 - part)];
    if (fabric.photo.wrap) return fabric.wrap(part, turn);
    return fabric.on(wide(Math.min(rows - 1, Math.round((y / lens[COLS / 2]) * (rows - 1)))), y * 100);
  };
}
