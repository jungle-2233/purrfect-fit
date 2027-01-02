// 강아지에게 옷을 입히고 벗긴다. 옷 모양은 사이즈표와 강아지 치수로 만든다(tailor.js).
import * as THREE from "three";
import { poseBack } from "./back.js";
import { besideCloth } from "./beside.js";
import { CLOTH_FRAG, CLOTH_SHADOW, CLOTH_VERT, POSED } from "./cloth-shader.js";
import { makeFabric } from "./fabric.js";
import { FUR_FRAG, furVert } from "./fur.js";
import { smooth } from "./grid.js";
import { createMarks, firstHairs } from "./marks.js";
import { nextInOrder } from "./next.js";
import { readOutfit } from "./order.js";
import { createPrints } from "./prints.js";
import { STITCH_FRAG, stitchVert } from "./stitches.js";
import { strideShares } from "./stride.js";
import { createSwing } from "./swing.js";
import { createTailor } from "./tailor.js";
import { createVeil } from "./veil.js";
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
 * @param pose { nod, earGather, mouth } 품종마다 다른 자세 값
 * @param isGuest 옷을 안 입을 수도 있는 친구 강아지인지(tailor.js)
 * @param redraw 입고 있는 옷이나 털이 뒤늦게 바뀌었을 때 부르는 함수
 */
export function createWardrobe({ dog, U, fur, skin, group, caster, mat, pose, isGuest, redraw }) {
  let worn = null; // { item, size, outfit }
  let made = null; // 입고 있는 옷(tailor.js)
  let dress = null; // 그 옷의 모양(parcel.js)
  let swing = null; // 그 옷의 남는 천(swing.js). 몸에 맞는 옷은 null
  let beside = null; // 긁는 뒷발이 그 옷을 비켜 가게 재는 것(beside.js)
  let meshes = [];
  let turn = 0;
  let round = 0; // 입은 옷을 다시 만든 횟수
  let shown = 0; // 지금 그리는 털 수
  let isClosed = false;
  let coming = []; // 곧 입을 것 같은 옷들(DogOutfit)
  const marks = createMarks({ dog, U, fur, skin });
  const tailor = createTailor({ dog, pose, onMarks, isGuest });
  const prints = createPrints();
  /** 옷을 입히기 전에 꼭 봐야 하는 털 수. 더 심은 털은 옆의 털을 따라 두고, 입힌 뒤에 이어서 본다(marks.js) */
  const needed = () => Math.min(shown, firstHairs(dog.fur));
  const materials = new Map(); // 옷을 갈아입어도 그대로 쓴다. 버리면 다음 옷에서 셰이더를 다시 준비하느라 화면이 멈춘다

  /** 입고 있는 옷에서 더 본 털의 표시가 왔다 */
  function onMarks(sheet) {
    marks.add(sheet);
    redraw();
  }

  /** 이름이 같으면 만들어 둔 재질을 쓴다 */
  function material(name, vert, frag, options) {
    if (!materials.has(name)) materials.set(name, mat(vert, frag, options));
    return materials.get(name);
  }
  const both = { side: THREE.DoubleSide };
  const clothMaterial = () => material("cloth", CLOTH_VERT, CLOTH_FRAG, both);
  const pileMaterial = (layers) => material(`fur${layers}`, furVert(POSED, layers), FUR_FRAG, both);
  const threadMaterial = () => material("thread", stitchVert(POSED), STITCH_FRAG);
  const castMaterial = () => {
    const uniforms = { ...U, uShade: { value: null }, uCloth: { value: null }, uWeave: { value: null } };
    return material("cast", CLOTH_VERT, CLOTH_SHADOW, { ...both, uniforms });
  };

  const veilMaterial = () => {
    const uniforms = { ...U, uShade: { value: null }, uVeil: { value: null } };
    return material("veil", CLOTH_VERT, CLOTH_SHADOW, { side: THREE.FrontSide, uniforms });
  };
  const veil = createVeil(U, veilMaterial);

  /** 옷을 벗긴다 */
  function clear() {
    for (const m of meshes) {
      m.removeFromParent();
      m.geometry.dispose(); // 그래픽 카드에서만 비운다. 다시 입으면 저절로 올라간다
    }
    meshes = [];
    made = dress = beside = null;
    swing?.dispose();
    swing = null;
    U.uBack.value.forEach((ring) => ring.set(0, 0, 0, 0));
    U.uMoves.value?.dispose();
    U.uMoves.value = null;
    veil.put(null);
  }

  const weaveOf = ({ weave = "plain", trim = weave }) => prints.weave(`${weave}/${trim}`, () => weaveImage(weave, trim));

  /** 옷감의 결을 셰이더에 넘긴다. */
  function setWeave({ material: stuff, shape }, size) {
    const { weave = "plain", trim = weave } = stuff,
      cm = shape.fabric.aroundCm ? makeFabric(shape, size).cm : [1, 1]; // 판초는 결을 따로 붙이지 않는다
    U.uWeave.value = weaveOf(stuff);
    U.uGrain.value.fromArray(grainOf(weave, cm));
    U.uTrim.value.fromArray(grainOf(trim, cm));
    U.uGloss.value.set(WEAVES[weave].shine, WEAVES[weave].fuzz);
  }

  /** 옷 한 벌을 그리는 모양과 재질 [[화면에 그릴 것], [그림자에 그릴 것]] */
  const layersOf = ({ geometry, thread, fur: pile }) => [
    [[geometry, clothMaterial()], thread && [thread, threadMaterial()], pile && [pile, pileMaterial(pile.instanceCount)]].filter(Boolean),
    [[geometry, castMaterial()]],
  ];

  /** 만든 옷(tailor.js)으로 갈아입힌다. null이면 벗기만 한다 */
  function put(next) {
    clear();
    if (next) {
      made = next;
      dress = next.dress;
      const { geometry, picture } = dress;
      layersOf(dress).forEach((layers, i) => {
        for (const layer of layers) {
          const mesh = new THREE.Mesh(...layer);
          mesh.frustumCulled = false;
          (i ? caster : group).add(mesh);
          meshes.push(mesh);
        }
      });
      U.uMoves.value = picture;
      if (dress.slack) {
        swing = createSwing(dress.slack, U);
        swing.put();
      }
      beside = besideCloth(geometry, dog.meta.bones.map((b) => b.name), U.uFit.value.w);
      veil.put(geometry);
    }
    tailor.wear(next);
    marks.put(next);
  }

  const print = ({ item, outfit }) => prints.cloth(outfit.baseUrl + item.textureUrl);

  /** 곧 입을 것 같은 옷을 쉬는 동안 미리 만들고 무늬 그림도 받아 둔다 */
  function prepare() {
    const next = nextInOrder(coming, worn?.outfit).map(readOutfit).filter(Boolean);
    for (const one of tailor.plan(next)) print(one).catch(() => {}); // 못 받으면 입힐 때 다시 받는다
  }

  /** 강아지가 바뀌어 만들어 둔 옷을 다 버렸을 때, 입고 있던 옷을 다시 만들어 갈아입힌다 */
  async function remake() {
    const was = worn,
      mine = ++round,
      alive = () => worn === was && mine === round;
    const remade = was && tailor.make(was.item, was.size, needed, alive);
    prepare();
    const ready = await remade;
    if (!ready || !alive()) return;
    put(ready);
    redraw();
  }

  return {
    /**
     * @param outfit null이면 벗는다. { item, sizeLabel, baseUrl }이면 입힌다. baseUrl은 무늬 그림이 있는 폴더 주소
     * @returns 입혔으면 true, 옷을 만드는 동안 다른 옷을 골랐으면 false
     */
    async wear(outfit) {
      const mine = ++turn;
      if (!outfit) {
        if (worn) put(null);
        else tailor.wear(null); // 만들던 옷이 있으면 그만둔다
        worn = null;
        prepare();
        return true;
      }
      const next = readOutfit(outfit);
      if (!next) throw new Error(`3D로 입힐 수 없는 옷: ${outfit.item.productId} ${outfit.sizeLabel}`);
      const { item, size } = next,
        alive = () => mine === turn,
        [texture, ready] = await Promise.all([print(next), tailor.make(item, size, needed, alive)]).catch((error) => {
          if (alive()) throw error;
          return []; // 그사이 다른 옷을 골랐으면 못 만들었어도 알리지 않는다
        });
      if (!ready || !alive()) return false;
      if (U.uCloth.value !== texture) U.uCloth.value?.dispose(); // 그래픽 카드에서만 비운다
      U.uCloth.value = texture;
      U.uLining.value.set(item.lining);
      U.uBump.value = item.material.bump ?? 1.6;
      worn = next;
      setWeave(item, size);
      if (ready !== made) put(ready); // 같은 모양을 이미 입고 있으면 그대로 둔다
      prepare();
      return true;
    },
    /** 옷 한 벌을 바로 만들어 두기만 하고 입히지는 않는다. 다음에 wear를 부르면 기다리지 않고 입는다. @returns 그릴 준비를 할 것들 [화면에 그릴 것, 그림자에 그릴 것, 그림] */
    async prepare(outfit) {
      const next = readOutfit(outfit);
      if (!next) throw new Error(`3D로 입힐 수 없는 옷: ${outfit.item.productId} ${outfit.sizeLabel}`);
      const [picture, ready] = await Promise.all([print(next), tailor.make(next.item, next.size, needed, () => !isClosed)]);
      if (!ready) return [[], [], []];
      const [seen, cast] = layersOf(ready.dress),
        mesh = (layer) => new THREE.Mesh(...layer);
      return [seen.map(mesh), [...cast, [ready.dress.geometry, veilMaterial()]].map(mesh), [picture, weaveOf(next.item.material)]];
    },
    /** 곧 입을 것 같은 옷들(DogOutfit)을 쉬는 동안 미리 만들어 둔다. 앞에 있는 것부터 만든다 */
    plan(outfits) {
      coming = outfits;
      prepare();
    },
    isCrowded: tailor.isCrowded,
    /** 입고 있는 옷의 상품. 벗었으면 null */
    get wornId() {
      return worn?.item.productId ?? null;
    },
    /** 강아지 치수나 털 모양이 바뀌었을 때. 입고 있던 옷은 새 치수로 다시 만들어지면 갈아입힌다 */
    async setFit(fit) {
      if (tailor.refit(fit, { curl: U.uCurl.value, long: U.uFurLong.value })) await remake();
    },
    /** 움직일 때마다. motion = 화면의 강아지를 움직이는 뼈대, dt = 지난 시간(초), isSmall = 화면에서 작게 보여 천의 흔들림을 셈하지 않을지 */
    pose(motion, dt, isSmall) {
      motion.beside = beside;
      if (!dress) return;
      const { back, swings } = dress;
      if (back) poseBack(back, motion.now, U.uBack);
      U.uLick.value = motion.low;
      const walk = smooth(0, 1, motion.walk) * (1 - motion.low),
        { ahead, under, behind } = strideShares(motion.swings(), swings, walk);
      U.uWalk.value = walk;
      U.uAhead.value.fromArray(ahead);
      U.uUnder.value.fromArray(under);
      U.uBehind.value.fromArray(behind);
      if (isSmall) swing?.rest();
      else swing?.update(motion.now, dt, motion.turn, motion.at, walk);
    },
    /** 화면을 그리기 전에 장면마다. 옷 앞으로 나온 털을 가릴 수 있게 옷의 깊이를 적는다 */
    veil: veil.draw,
    /** 털을 더 심거나 잘라 털 자료가 바뀌었을 때. 잘랐으면 입고 있던 옷도 새 털에 맞춰 다시 만들어 갈아입힌다 */
    async refur(dresses = true) {
      marks.refur();
      if (dresses && tailor.refur()) await remake();
    },
    /** 그리는 털 수가 바뀌었을 때 */
    show(strands) {
      shown = strands;
    },
    /** 처음 입힐 때 화면이 멈추지 않게, 옷을 그리는 셰이더를 미리 준비할 것들. 앞은 화면, 뒤는 그림자에 그린다 */
    samples() {
      // position이 없는 모양으로 준비하면 three.js가 다른 셰이더로 여겨서, 입힐 때 또 준비한다
      const blank = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(3), 3)),
        cloth = new THREE.Mesh(blank, clothMaterial()),
        cast = new THREE.Mesh(blank, castMaterial());
      cloth.add(new THREE.Mesh(blank, threadMaterial()));
      cast.add(new THREE.Mesh(blank, veilMaterial()));
      return [cloth, cast];
    },
    dispose() {
      isClosed = true;
      turn++; // 만들고 있던 옷이 다 되어도 입히지 않는다
      clear();
      tailor.close();
      prints.dispose();
      veil.dispose();
      for (const one of materials.values()) one.dispose();
    },
  };
}
