// 강아지에게 옷을 입히고 벗긴다. 옷 모양은 누를 때 사이즈표와 강아지 치수로 그 자리에서 만든다.
import * as THREE from "three";
import { makeBody } from "./body.js";
import { CLOTH_FRAG, CLOTH_SHADOW, CLOTH_VERT } from "./cloth-shader.js";
import { makeClothGrid } from "./cloth-grid.js";
import { makeFabric } from "./fabric.js";
import { coverSkin, fitFur } from "./hair.js";
import { pack } from "./pack.js";
import { makePoncho } from "./poncho.js";
import { withKind } from "./kinds.js";
import { makeTube } from "./tube.js";
import { grainOf, weaveImage, WEAVES } from "./weave.js";

/** 옷 종류마다 틀 하나. 여기에 없는 종류는 3D로 입히지 않는다. */
const TEMPLATES = { vest: makeTube, tshirt: makeTube, poncho: makePoncho };

/**
 * 강아지 한 마리의 옷 입히기. animated/dog.js가 강아지를 만들 때 함께 만든다.
 * @param dog { meta, reach, skin, fur } 강아지 파일에서 읽은 값
 * @param U 강아지와 함께 쓰는 셰이더 값
 * @param fur 털의 geometry
 * @param skin 피부의 geometry
 * @param group 화면에 그릴 것을 담는 곳
 * @param caster 그림자를 드리울 것을 담는 곳
 * @param mat (정점 셰이더, 조각 셰이더, 설정) => 재질
 */
export function createWardrobe({ dog, U, fur, skin, group, caster, mat }) {
  let fit = null;
  let body = null; // 지금 치수의 몸. 치수가 바뀌면 다시 만든다
  let worn = null; // { item, size }
  let meshes = [];
  let touch = null; // 털과 살이 옷에 닿는지 볼 때 쓰는 표
  let turn = 0;
  let shown = 0; // 지금 그리는 털 수
  let marked = 0; // 옷에 덮였는지 표시해 둔 털 수
  let whole = false; // 털 모양을 통째로 다시 보내기로 했고 아직 안 그렸는지
  const loader = new THREE.TextureLoader();

  /** 옷에 닿는 털과 살에 표시한다. 안 입었으면 모두 0 */
  function markAll() {
    const hair = new Uint8Array(dog.fur.root.length);
    const under = touch ? touch.cover.under : new Uint8Array(skin.attributes.position.count);
    fur.setAttribute("aHide", new THREE.InstancedBufferAttribute(hair, 4, true));
    skin.setAttribute("aUnder", new THREE.BufferAttribute(under, 1));
    // 옷 위에 눕혀 둔 털을 원래 모양으로 되돌린다
    const { value: shapes } = U.uPts;
    shapes.image.data.set(dog.fur.pts);
    shapes.clearUpdateRanges();
    shapes.needsUpdate = whole = true;
    shapes.onUpdate = () => (whole = false);
    marked = 0;
    markFur();
  }

  /** 지금 그리는 털까지만 표시한다. 아직 안 그리는 털은 늘어날 때 이어서 계산한다. */
  function markFur() {
    if (!touch || marked >= shown) return;
    const hair = fur.attributes.aHide;
    const look = { curl: U.uCurl.value, long: U.uFurLong.value };
    fitFur(body, touch.grid, touch.cover, dog.fur, U.uPts.value.image.data, look, hair.array, marked, shown);
    if (marked) sendShapes(marked, shown);
    hair.addUpdateRange(marked * 4, (shown - marked) * 4);
    hair.needsUpdate = true;
    marked = shown;
  }

  /** 털이 늘어날 때는 새로 그리는 털의 모양만 그래픽 카드로 보낸다. */
  function sendShapes(from, to) {
    if (whole) return;
    const { value: shapes } = U.uPts,
      { width } = shapes.image,
      K = dog.meta.K;
    // 구간은 한 줄 안에 있어야 하고, three.js가 점 하나를 값 네 개로 세므로 4를 곱한다
    for (let at = from * K; at < to * K;) {
      const end = Math.min(to * K, (Math.floor(at / width) + 1) * width);
      shapes.addUpdateRange(at * 4, (end - at) * 4);
      at = end;
    }
    shapes.needsUpdate = true;
  }

  function clear() {
    for (const m of meshes) {
      m.removeFromParent();
      m.geometry.dispose();
      m.material.dispose();
    }
    meshes = [];
    touch = null;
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

  /** 입고 있는 옷을 지금 강아지 치수에 맞춰 새로 만든다. */
  function build() {
    clear();
    if (worn && fit) {
      body ??= makeBody(dog, fit);
      const made = TEMPLATES[worn.item.templateType](body, worn.item, worn.size);
      const sewn = pack(body, made.parts);
      const geometry = toGeometry(sewn);
      const cloth = new THREE.Mesh(geometry, mat(CLOTH_VERT, CLOTH_FRAG, { side: THREE.DoubleSide }));
      const shade = { ...U, uShade: { value: null }, uCloth: { value: null }, uWeave: { value: null } };
      const cast = new THREE.Mesh(
        geometry,
        mat(CLOTH_VERT, CLOTH_SHADOW, { side: THREE.DoubleSide, uniforms: shade }),
      );
      cloth.frustumCulled = cast.frustumCulled = false;
      group.add(cloth);
      caster.add(cast);
      meshes = [cloth, cast];
      const grid = makeClothGrid(sewn, made.rims);
      touch = { grid, cover: coverSkin(body, grid, made.rims) };
    }
    // 속성의 자료를 바꿔 끼우려면 그래픽 카드에 올린 옛 자료를 먼저 버려야 한다
    fur.dispose();
    skin.dispose();
    markAll();
  }

  return {
    /**
     * @param outfit null이면 벗는다. { item, sizeLabel, baseUrl }이면 입힌다. baseUrl은 무늬 그림이 있는 폴더 주소
     * @returns 입혔으면 true, 그림을 받는 동안 다른 옷을 골랐으면 false
     */
    async wear(outfit) {
      const mine = ++turn;
      if (!outfit) {
        if (worn) {
          worn = null;
          build();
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
      build();
      return true;
    },
    /** 강아지 치수가 바뀌었을 때 */
    setFit(next) {
      fit = next;
      body = null;
      if (worn) build();
    },
    /** 털을 더 받아 털 자료가 바뀌었을 때 */
    refur: markAll,
    /** 그리는 털 수가 바뀌었을 때 */
    show(strands) {
      shown = strands;
      markFur();
    },
    dispose() {
      turn++; // 받고 있던 그림이 와도 입히지 않는다
      clear();
      U.uCloth.value?.dispose();
      U.uWeave.value?.dispose();
    },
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
