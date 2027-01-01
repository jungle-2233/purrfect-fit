// 신발을 신기고 벗긴다. 발의 뼈를 따라 함께 꺾이고, 신발 속의 털과 살은 그리지 않는다.
import * as THREE from "three";
import { smooth } from "../headwear/head.js";
import { measureFeet } from "./feet.js";
import { FOOTWEAR } from "./items.js";
import { KINDS } from "./shoes.js";

const IMAGES = "/footwear/"; // 신발의 무늬 그림이 있는 폴더(public)

/** 털·살 셰이더(animated/dog.js)와 함께 쓰는 값. 앞발과 뒷발의 신발 목: x + y * (발에서 앞쪽으로 간 거리) = 높이, z = 발 뒤끝의 자리, w = 털이 목 아래로 늘어져도 되는 길이(0이면 안 신음) */
export const footwearUniforms = () => ({ uShoe: { value: [0, 1].map(() => new THREE.Vector4(0, 0, 0, 0)) } });

/** 다리뼈의 번호는 위에서 아래로 셋씩 이어진다(fore·fmeta·fpaw, shin·hmeta·hpaw) */
export const FOOT_COVER = /* glsl */ `
uniform vec4 uShoe[2];
float legPart(vec3 id, vec3 w, float first) { return dot(w, step(abs(id - first - 1.), vec3(1.5))); }
vec4 shoeOf(vec3 id, vec3 w) { return legPart(id, w, float(FORE_L)) + legPart(id, w, float(FORE_R)) > .5 ? uShoe[0] : legPart(id, w, float(SHIN_L)) + legPart(id, w, float(SHIN_R)) > .5 ? uShoe[1] : vec4(0.); }
float shoeTop(vec4 s, float z) { return s.x + s.y * (z - s.z); }
// 신발 속에 뿌리가 있는 털은 없애고(gone), 위에서 늘어진 털은 신발 목을 조금만 덮는다
vec3 shod(vec3 p, vec3 root, vec3 id, vec3 w, float seed, out bool gone) {
  vec4 s = shoeOf(id, w); gone = false; if (s.w == 0.) return p;
  if (root.y < shoeTop(s, root.z)) { gone = true; return p; }
  mat3x4 A = NOW(id, w); vec3 base = vec4(root, 1.) * A; p = mix(base, p, mix(.3, 1., smoothstep(0., s.w * 3.5, root.y - shoeTop(s, root.z))));   // 목 바로 위의 털은 신발에 눌린다
  vec3 q = p - vec3(A[0].w, A[1].w, A[2].w); q = A[0].xyz * q.x + A[1].xyz * q.y + A[2].xyz * q.z;
  float low = shoeTop(s, root.z) - s.w * (.25 + .75 * seed); if (q.y >= low) return p;
  return vec4(mix(root, q, (root.y - low) / max(root.y - q.y, 1e-5)), 1.) * A;
}`;

/**
 * @param dog { meta, skin: { pos, bone, wgt } } (feet.js의 measureFeet와 같다)
 * @param U 강아지와 함께 쓰는 셰이더 값, group = 화면에 그릴 것을 담는 곳, caster = 그림자를 드리울 것을 담는 곳
 * @param redraw 뒤늦게 바뀌어 다시 그려야 할 때 부르는 함수
 */
export function createFootwear({ dog, U, group, caster, redraw }) {
  const seen = new THREE.Group(),
    shadow = new THREE.Group(),
    images = new Map(),
    loader = new THREE.TextureLoader(),
    bones = dog.meta.bones.map(() => new THREE.Bone()),
    skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
  group.add(seen);
  caster.add(shadow);
  let fit = null,
    feet = null,
    worn = null,
    turn = 0;

  function clear() {
    for (const one of [seen, shadow]) {
      one.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      one.clear();
    }
    U.uShoe.value.forEach((v) => v.set(0, 0, 0, 0));
  }
  const kit = {
    image(name, colored = true, repeat = [1, 1]) {
      const one = images.get(name).clone();
      one.wrapS = one.wrapT = THREE.RepeatWrapping;
      one.repeat.set(...repeat);
      one.anisotropy = 8;
      if (colored) one.colorSpace = THREE.SRGBColorSpace;
      one.needsUpdate = true;
      return one;
    },
  };
  async function fetchImages(item) {
    const common = { boot: ["canvas", "velcro", "tread"], rain: ["soft", "velcro", "tread"], balloon: ["crease"], sneaker: ["canvas", "velcro", "mesh", "lugs"], clog: ["tread"] }[item.kind].map((n) => `${n}.webp`);
    await Promise.all(
      [...common, item.texture, item.label, ...(item.faces ?? [])].filter(Boolean).map(async (name) => {
        if (!images.has(name)) images.set(name, await loader.loadAsync(IMAGES + name));
      }),
    );
  }

  /** 점마다 어느 뼈를 얼마나 따라갈지. 발등은 앞으로 나올수록 발바닥 뼈만 따라간다 */
  function rig(geometry, foot, rigid) {
    const { position } = geometry.attributes,
      index = new Uint16Array(position.count * 4),
      weight = new Float32Array(position.count * 4);
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i),
        leg = foot.leg(y),
        ahead = rigid ? 1 : smooth(0.1, 0.45, (position.getZ(i) - leg.z - leg.rz) / foot.long),
        w = leg.w.map((v, k) => v * (1 - ahead) + (k === 2 ? ahead : 0));
      w.forEach((v, k) => {
        index[i * 4 + k] = foot.bones[k];
        weight[i * 4 + k] = v;
      });
    }
    geometry.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
    geometry.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
  }
  function put(geometry, material, to) {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bindMode = THREE.DetachedBindMode;
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.frustumCulled = false;
    to.add(mesh);
  }

  function build() {
    clear();
    if (!worn) return;
    feet ??= measureFeet(dog, fit);
    const { make, top, frontOnly } = KINDS[worn.item.kind];
    for (const foot of feet) {
      if (frontOnly && !foot.front) continue;
      for (const { mesh, rigid } of make(foot, worn.item, kit)) {
        rig(mesh.geometry, foot, rigid);
        put(mesh.geometry, mesh.material, seen);
        put(mesh.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), shadow);
      }
      const [front, back] = top.map((v) => v * foot.long);
      U.uShoe.value[foot.front ? 0 : 1].set(back, (front - back) / foot.long, foot.heel, foot.long * 0.07);
    }
  }

  return {
    /**
     * @param outfit 신길 상품(DogOutfit). item.footwear는 items.js의 id다. null이면 벗는다
     * @returns 신었으면 true, 그사이 다른 것을 골랐으면 false
     */
    async wear(outfit) {
      const mine = ++turn,
        item = outfit && FOOTWEAR.find(({ id }) => id === outfit.item.footwear);
      if (outfit && !item) throw new Error(`3D로 신길 수 없는 신발: ${outfit.item.footwear}`);
      if (item) await fetchImages(item);
      if (mine !== turn) return false;
      worn = item && { productId: outfit.item.productId, item };
      build();
      redraw();
      return true;
    },
    get wornId() {
      return worn?.productId ?? null;
    },
    setFit(f) {
      fit = f;
      feet = null;
      if (worn) build();
    },
    /** 움직일 때마다. now = 뼈마다의 행렬(3x4) */
    follow(now) {
      if (!worn) return;
      bones.forEach((b, i) => b.matrixWorld.set(...now.subarray(i * 12, i * 12 + 12), 0, 0, 0, 1));
      skeleton.update();
    },
    get feet() {
      return (feet ??= measureFeet(dog, fit));
    },
    dispose() {
      turn++;
      clear();
      skeleton.dispose();
      images.forEach((one) => one.dispose());
    },
  };
}
