// 강아지에게 옷을 입히고 벗긴다. 옷 모양은 누를 때 사이즈표와 강아지 치수로 그 자리에서 만든다.
import * as THREE from "three";
import { poseBack } from "./back.js";
import { makeBody } from "./body.js";
import { CLOTH_FRAG, CLOTH_SHADOW, CLOTH_VERT, POSED } from "./cloth-shader.js";
import { makeDress, TEMPLATES } from "./dress.js";
import { makeFabric } from "./fabric.js";
import { FUR_FRAG, furVert } from "./fur.js";
import { withKind } from "./kinds.js";
import { createMarks } from "./marks.js";
import { STITCH_FRAG, stitchVert } from "./stitches.js";
import { finish, inTurns } from "./turns.js";
import { grainOf, weaveImage, WEAVES } from "./weave.js";

/**
 * 강아지 한 마리의 옷 입히기. animated/dog.js가 강아지를 만들 때 함께 만든다.
 * @param dog { meta, reach, skin, fur } 강아지 파일에서 읽은 값
 * @param U 강아지와 함께 쓰는 셰이더 값
 * @param fur 털의 geometry
 * @param skin 피부의 geometry
 * @param group 화면에 그릴 것을 담는 곳
 * @param caster 그림자를 드리울 것을 담는 곳
 * @param mat (정점 셰이더, 조각 셰이더, 설정) => 재질
 * @param poser 자세를 미리 보는 뼈대(motion.js). 화면의 강아지와 따로 움직인다
 */
export function createWardrobe({ dog, U, fur, skin, group, caster, mat, poser }) {
  let fit = null;
  let body = null; // 지금 치수의 몸. 치수가 바뀌면 다시 만든다
  let worn = null; // { item, size }
  let dress = null; // 입고 있는 옷(dress.js)
  let meshes = [];
  let turn = 0;
  const loader = new THREE.TextureLoader();
  const marks = createMarks({ dog, U, fur, skin });

  /** 옷을 벗긴다 */
  function clear() {
    for (const m of meshes) {
      m.removeFromParent();
      m.geometry.dispose();
      m.material.dispose();
    }
    meshes = [];
    dress = null;
    U.uBack.value.forEach((ring) => ring.set(0, 0, 0, 0));
    U.uMoves.value?.dispose();
    U.uMoves.value = null;
  }

  /** 옷감의 결을 셰이더에 넘긴다. */
  function setWeave({ material, shape }, size) {
    const { weave = "plain", trim = weave } = material,
      { data, size: side } = weaveImage(weave, trim),
      picture = new THREE.DataTexture(data, side, side),
      cm = shape.fabric.aroundCm ? makeFabric(shape, size).cm : [1, 1]; // 판초는 결을 따로 붙이지 않는다
    picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
    picture.magFilter = THREE.LinearFilter;
    picture.minFilter = THREE.LinearMipmapLinearFilter;
    picture.generateMipmaps = true;
    picture.anisotropy = 8;
    picture.needsUpdate = true;
    U.uWeave.value?.dispose();
    U.uWeave.value = picture;
    U.uGrain.value.fromArray(grainOf(weave, cm));
    U.uTrim.value.fromArray(grainOf(trim, cm));
    U.uGloss.value.set(WEAVES[weave].shine, WEAVES[weave].fuzz);
  }

  /** 옷을 지금 강아지 치수로 만들고, 옷에 닿는 털도 미리 본다. 오래 걸려서 중간중간 쉰다(turns.js) */
  function* make({ item, size }) {
    body ??= makeBody(dog, fit);
    yield;
    const next = yield* makeDress(body, poser, item, size);
    return { ...next, ready: yield* marks.prepare(next.touch) };
  }

  /** 만든 옷으로 갈아입힌다. null이면 벗기만 한다 */
  function put(next) {
    clear();
    if (next) {
      const { geometry, thread, picture, fur: pile } = next,
        cloth = new THREE.Mesh(geometry, mat(CLOTH_VERT, CLOTH_FRAG, { side: THREE.DoubleSide })),
        uniforms = { ...U, uShade: { value: null }, uCloth: { value: null }, uWeave: { value: null } },
        cast = new THREE.Mesh(geometry, mat(CLOTH_VERT, CLOTH_SHADOW, { side: THREE.DoubleSide, uniforms }));
      group.add(cloth);
      caster.add(cast);
      meshes = [cloth, cast];
      if (thread) {
        const stitches = new THREE.Mesh(thread, mat(stitchVert(POSED), STITCH_FRAG));
        group.add(stitches);
        meshes.push(stitches);
      }
      if (pile) {
        const tufts = new THREE.Mesh(pile, mat(furVert(POSED, pile.instanceCount), FUR_FRAG, { side: THREE.DoubleSide }));
        group.add(tufts);
        meshes.push(tufts);
      }
      for (const mesh of meshes) mesh.frustumCulled = false;
      U.uMoves.value = picture;
      dress = next;
    }
    marks.put(next?.ready ?? null);
  }

  return {
    /**
     * @param outfit null이면 벗는다. { item, sizeLabel, baseUrl }이면 입힌다. baseUrl은 무늬 그림이 있는 폴더 주소
     * @returns 입혔으면 true, 옷을 만드는 동안 다른 옷을 골랐으면 false
     */
    async wear(outfit) {
      const mine = ++turn;
      if (!outfit) {
        if (worn) {
          worn = null;
          put(null);
        }
        return true;
      }
      const { sizeLabel, baseUrl } = outfit,
        item = withKind(outfit.item);
      const size = item.sizes.find((row) => row.sizeLabel === sizeLabel);
      if (!size || !TEMPLATES[item.templateType]) {
        throw new Error(`3D로 입힐 수 없는 옷: ${item.productId} ${sizeLabel}`);
      }
      const texture = await loader.loadAsync(baseUrl + item.textureUrl);
      // 만드는 동안 강아지 치수가 바뀌면 처음부터 다시 만든다
      let next = null,
        made = null;
      while (mine === turn && !next) {
        made = fit;
        next = await inTurns(make({ item, size }), () => mine === turn && made === fit);
      }
      if (mine !== turn) {
        texture.dispose();
        return false;
      }
      texture.wrapS = THREE.RepeatWrapping;
      texture.anisotropy = 8;
      U.uCloth.value?.dispose();
      U.uCloth.value = texture;
      U.uLining.value.set(item.lining);
      U.uBump.value = item.material.bump ?? 1.6;
      worn = { item, size };
      setWeave(item, size);
      put(next);
      return true;
    },
    /** 강아지 치수가 바뀌었을 때 */
    setFit(next) {
      fit = next;
      body = null;
      if (worn) put(finish(make(worn)));
    },
    /** 움직일 때마다. motion = 화면의 강아지를 움직이는 뼈대 */
    pose(motion) {
      if (!dress) return;
      const { back, swings } = dress;
      if (back) poseBack(back, motion.now, U.uBack);
      U.uLick.value = motion.low;
      const swing = motion.swings().map((angle, leg) => {
        const { ahead, behind } = swings,
          pair = leg >> 1;
        return (1 - motion.low) * Math.max(-1.2, angle < 0 ? angle / ahead[pair] : -angle / behind[pair]);
      });
      U.uSwing.value.fromArray(swing.map((v) => Math.min(1.2, v)));
    },
    /** 털을 더 받아 털 자료가 바뀌었을 때 */
    refur: marks.refur,
    /** 그리는 털 수가 바뀌었을 때 */
    show: marks.show,
    dispose() {
      turn++; // 만들고 있던 옷이 다 되어도 입히지 않는다
      clear();
      U.uCloth.value?.dispose();
      U.uWeave.value?.dispose();
    },
  };
}
