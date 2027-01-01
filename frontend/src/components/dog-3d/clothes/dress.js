// 옷 한 벌을 화면에 그리는 데 필요한 것을 모두 만든다. 오래 걸려서 중간중간 쉰다(turns.js).
import * as THREE from "three";
import { makeBack } from "./back.js";
import { makeClothGrid, rimsOf } from "./cloth-grid.js";
import { coverSkin } from "./cover.js";
import { makeFur } from "./fur.js";
import { furMoves } from "./hair-moves.js";
import { makeHarness } from "./harness.js";
import { KEY_POSES, makeMoves } from "./moves.js";
import { pack } from "./pack.js";
import { makePoncho } from "./poncho.js";
import { makeSlack } from "./slack.js";
import { makeStitches, stitchOf } from "./stitches.js";
import { makeTube } from "./tube.js";

/** 옷 종류마다 틀 하나. 여기에 없는 종류는 3D로 입히지 않는다. */
export const TEMPLATES = { vest: makeTube, tshirt: makeTube, poncho: makePoncho, coverall: makeTube, harness: makeHarness };

/**
 * @param fitted 지금 치수의 몸(makeBody), poser = 자세를 미리 보는 뼈대(motion.js)
 * @param size 사이즈표 한 줄
 * @returns { geometry, thread 박음질(없으면 null), picture 자세별 옷 모양(moves.js), back 꼬리털이 기대는 등(back.js), swings 자세마다 다리가 돈 각도, slack 움직일 때 출렁일 남는 천(slack.js. 안 남으면 null), touch 털과 살이 옷에 닿는지 볼 때 쓰는 표 }
 */
export function* makeDress(fitted, poser, item, size) {
  const { parts, rims, body = fitted } = yield* TEMPLATES[item.templateType](fitted, item, size); // body = 작은 옷에 눌린 몸
  yield;
  const sewn = pack(body, parts),
    thread = makeStitches(sewn, parts, stitchOf(item.material)),
    toRim = rimsOf(sewn, rims),
    grid = makeClothGrid(sewn, toRim);
  yield;
  const cover = coverSkin(body, grid, rims);
  yield;
  const { picture, poses } = yield* makeMoves(body, sewn, parts, toRim, (pose) => poser.poseAt(pose));
  yield;
  const geometry = toGeometry(sewn),
    slack = makeSlack(body, sewn, parts, item, size);
  return {
    geometry,
    fur: makeFur(sewn, parts, geometry),
    thread,
    picture,
    back: makeBack(body, sewn),
    swings: measureSwings(poser),
    slack,
    touch: { body, grid, cover, moved: furMoves(body, poses, rims) },
  };
}

/** 미리 본 자세에서 다리가 돈 각도 { ahead: [앞다리, 뒷다리], under, behind } */
function measureSwings(poser) {
  const at = (pose, leg) => {
    poser.poseAt(KEY_POSES[pose]);
    return poser.swings()[leg];
  };
  return {
    ahead: [at("reach", 0), at("push", 2)],
    under: [at("kick", 0), at("reach", 2)],
    behind: [at("push", 0), at("kick", 2)],
  };
}

function toGeometry(cloth) {
  const geometry = new THREE.BufferGeometry();
  const parts = {
    position: [cloth.pos, 3],
    aNor: [cloth.nor, 3],
    aUv: [cloth.uv, 2],
    aEdge: [cloth.edge, 2],
    aBone: [cloth.bone, 4],
    aWgt: [cloth.wgt, 3],
    aTint: [cloth.tint, 4],
    aFree: [cloth.free, 1],
    aHow: [cloth.how, 2],
  };
  for (const [name, [data, size]] of Object.entries(parts))
    geometry.setAttribute(name, new THREE.BufferAttribute(data, size));
  return geometry.setIndex(new THREE.BufferAttribute(cloth.index, 1));
}
