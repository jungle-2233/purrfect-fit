// 상품에 적힌 부품을 몸통 옷에 붙인다. 부품은 모두 만들어 둔 옷 겉면 위에 얹으므로 강아지와 사이즈가 달라도 따라간다.
import { COLS } from "./grid.js";
import { makeRing, makeZipper } from "./hardware.js";
import { makeHood } from "./hood.js";
import { makeLapel } from "./lapel.js";
import { buttonSpots, pocketRise } from "./place.js";
import { makeSkirt } from "./skirt.js";
import { makeSurface } from "./surface.js";
import { makeButtons, makePockets } from "./trims.js";

/**
 * @param parts 상품이나 종류에 적힌 부품. { hood, lapel, skirt, pockets, buttons, zipper, ring } 가운데 있는 것만 붙인다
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
  if (parts?.skirt) add(makeSkirt(body, parts.skirt, on));
  const rise = parts?.pockets ? pocketRise(on.surface, parts.pockets, band * cloth.lens[COLS / 2]) : 0,
    lift = ({ atCm }) => atCm.map(([x, y]) => [x, y - (rise ?? 0) * 100]);
  if (parts?.pockets && rise !== null)
    made.push(...makePockets(body, on.surface, fabric, thick, { ...parts.pockets, atCm: lift(parts.pockets) }));
  if (parts?.buttons) {
    const { buttons } = parts,
      onPocket = buttons.onMm > 0, // 주머니 덮개에 단 단추는 주머니를 따라간다
      atCm = !onPocket ? buttons.atCm : rise === null ? [] : lift(buttons);
    made.push(...makeButtons(body, on.surface, { ...buttons, atCm: buttonSpots(on.surface, { ...buttons, atCm }) }));
  }
  if (parts?.zipper) made.push(...makeZipper(body, on.surface, cloth.lens[COLS / 2], thick, parts.zipper));
  if (parts?.ring) made.push(...makeRing(body, on.surface, thick, parts.ring));
  if (parts?.lapel) made.push(makeLapel(body, parts.lapel, on));
  if (parts?.hood) add(makeHood(body, parts.hood, on));
  return { parts: made, rims };
}
