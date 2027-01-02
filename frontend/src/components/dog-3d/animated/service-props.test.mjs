// 청진기가 어떤 견종과 치수에서도 목에서 뜨거나 파묻히지 않는지 본다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DOGS, readDog } from "../clothes/test-dogs.mjs";
import { breedOf } from "./dog-file.js";
import { createFeel, touchUniforms } from "./feel.js";
import { fitDog, fitPos } from "./fit.js";
import { Motion } from "./motion.js";
import { makeStethoscope } from "./service-props.js";

const SIZES = [{}, { neckCm: 17, chestCm: 27, backCm: 20 }, { neckCm: 40, chestCm: 62, backCm: 48 }, { neckCm: 30, chestCm: 40, backCm: 27 }];

for (const id of DOGS)
  test(`${id}: 청진기 줄이 털에 얹히고 목에서 뜨지 않는다`, () => {
    const { meta, a } = readDog(id), breed = breedOf(meta), motion = new Motion(meta.bones), skin = { pos: a.sPos, nor: a.sNor, idx: a.sIdx, bone: a.sBone, wgt: a.sWgt };
    const feel = createFeel({ motion, skin, uniforms: touchUniforms() });
    for (const cm of SIZES) {
      const fit = fitDog(cm, {}, breed), at = (p) => fitPos(fit, p);
      motion.resize(meta.bones.map((b) => ({ ...b, at: at(b.at) })), fit.scale, fit.legs, breed.mouth);
      feel.fit(at, fit.scale);
      const loop = makeStethoscope({ motion, skin, shell: feel.shell }).group.children[0].children[0].geometry, points = loop.attributes.position, fur = feel.shell(0.55), u = fit.scale;
      const { radialSegments } = loop.parameters, gaps = [];
      for (let ring = 0; ring <= 120; ring += 4) {
        let x = 0, y = 0, z = 0; for (let i = 0; i < radialSegments; i++) { const k = ring * (radialSegments + 1) + i; x += points.getX(k) / radialSegments; y += points.getY(k) / radialSegments; z += points.getZ(k) / radialSegments; }
        let least = Infinity; for (let i = 0; i < fur.length; i += 3) least = Math.min(least, Math.hypot(fur[i] - x, fur[i + 1] - y, fur[i + 2] - z));
        gaps.push(least / u);
      }
      const far = Math.max(...gaps), usual = [...gaps].sort((p, q) => p - q)[gaps.length >> 1];
      assert.ok(far < 0.018 && usual < 0.009, `${JSON.stringify(cm)}: 가장 뜬 곳 ${(far * 1000).toFixed(1)}mm, 보통 ${(usual * 1000).toFixed(1)}mm`);
    }
  });
