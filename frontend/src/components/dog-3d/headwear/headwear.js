// 모자를 씌우고 벗긴다. 머리뼈에 붙어서 고개를 따라 움직이고, 밑에 눌린 털은 모자 안쪽에 머문다.
import * as THREE from "three";
import { finish, inTurns } from "../clothes/turns.js";
import { add, len, measureHead, measuringHead, spot, sub, unit } from "./head.js";
import { makeCap, makeCone, makeCrown } from "./hats.js";
import { HEADWEAR } from "./items.js";

const MAKERS = {
  cone: makeCone,
  *cap(...all) { return makeCap(...all); },
  *crown(...all) { return makeCrown(...all); },
};
const IMAGES = "/headwear/"; // 모자의 무늬 그림이 있는 폴더(public)
const WIDE = 384; // 머리 둘레로 나눈 칸 수
const TALL = 192;
const NEAR = 4; // 비스듬한 벽에서 둘레를 살피는 칸 수
const PRESSED = 0.005; // 끈 옆으로 털이 함께 눌리는 폭(m)
const GAP = 0.0014; // 털이 모자 안쪽에서 떨어지는 거리(m). 큰 강아지는 털이 굵어서 몸집만큼 늘린다
const LOW = 0.02; // 이보다 낮게 솟은 모자(m)는 화면을 넓히지 않아도 된다
const AHEAD = 0.01; // 모자 바로 앞에 난 털이 모자 앞으로 나와도 되는 길이(m)

/** 털 셰이더(animated/dog.js)와 함께 쓰는 값. uHatAt = 머리 가운데의 자리, w = 모자를 썼으면 1 */
export const headwearUniforms = () => ({ uHat: { value: null }, uHatAt: { value: new THREE.Vector4() } });

/** 털의 점이 모자 밖으로 나가면 바로 안쪽으로 당긴다. root = 털뿌리(기본 자세), w·id = 따라가는 뼈 */
export const FUR_COVER = /* glsl */ `
#define AHEAD ${AHEAD}
uniform highp sampler2D uHat; uniform vec4 uHatAt; uniform float uShorn;   // uShorn = 미용한 강아지인지(groom/salon.js)
float coverAt(vec3 way) { return texture(uHat, vec2(atan(way.x, way.z) / 6.2831853 + .5, acos(clamp(way.y, -1., 1.)) / 3.14159265)).r; }   // 그 방향의 모자 안쪽까지. 안 덮였으면 0
vec3 covered(vec3 p, vec3 root, vec3 id, vec3 w) {
  if (uHatAt.w == 0.) return p;
  float onHead = dot(w, step(abs(id - float(HEAD)), vec3(.5)) + step(abs(id - float(NECK)), vec3(.5)) + step(abs(id - float(NAPE)), vec3(.5)) + step(abs(id - float(JAW)), vec3(.5))), onEar = dot(w, step(abs(id - float(EAR_L)), vec3(.5)) + step(abs(id - float(EAR_R)), vec3(.5)));
  if (onHead + onEar < .5) return p;
  mat3x4 H = NOW(vec3(float(HEAD)), vec3(1., 0., 0.)); vec3 q = p - vec3(H[0].w, H[1].w, H[2].w); q = H[0].xyz * q.x + H[1].xyz * q.y + H[2].xyz * q.z - uHatAt.xyz;
  float far = length(q); vec3 way = q / max(far, 1e-5), r = root - uHatAt.xyz; float most = coverAt(way), deep = length(r), own = coverAt(r / deep);
  if (uShorn > 0. && (own == 0.) != (most == 0.) && far > max(own, most) + .008 * uFit.w * step(own, 0.)) return vec4(uHatAt.xyz + (own == 0. ? r / deep * far : way * own), 1.) * H;   // 높이 부풀린 머리는 모자의 벽을 뚫지 않는다. 바깥에서 난 털은 바깥에 서고, 안에서 난 털은 모자 높이에서 눌린다
  if (most == 0. || far < most) return p;
  if (onEar > .3 && deep > most - .001) return p;   // 귀는 모자 밖으로 나온다. 모자가 덮은 귀뿌리의 털만 누른다
  float ahead = deep - most, worn = .004 * uFit.w;   // 모자는 살에 딱 붙어서 털뿌리가 조금 앞서도 눌린 털이다
  if (ahead > 0. && (ahead > worn || own == 0.)) { vec3 base = vec4(root, 1.) * H, d = p - base; return base + d * min(1., min(AHEAD, .004 + ahead) * uFit.w / max(length(d), 1e-5)); }   // 모자보다 앞에 난 털은 앞에 두고, 모자를 가릴 만큼 긴 것만 줄인다
  return vec4(uHatAt.xyz + way * most, 1.) * H;
}`;

/**
 * @param dog { meta, reach, skin, fur, eye } (head.js의 measureHead와 같다)
 * @param U 강아지와 함께 쓰는 셰이더 값, group = 화면에 그릴 것을 담는 곳, caster = 그림자를 드리울 것을 담는 곳
 * @param redraw 뒤늦게 바뀌어 다시 그려야 할 때 부르는 함수
 */
export function createHeadwear({ dog, U, group, caster, redraw }) {
  const seen = new THREE.Group(),
    shadow = new THREE.Group(),
    images = new Map(),
    loader = new THREE.TextureLoader();
  seen.matrixAutoUpdate = shadow.matrixAutoUpdate = false;
  group.add(seen);
  caster.add(shadow);
  let fit = null,
    head = null, // 지금 치수로 잰 머리. 처음 쓸 때 잰다
    worn = null, // { productId, item } item은 items.js의 한 줄
    now = null, // 쓰고 있는 모자(finish가 만든 것)
    rise = 0,
    turn = 0;
  const kept = new Map(); // 미리 만들어 둔 모자(prepare). 벗어도 버리지 않아서 다시 쓸 때 화면이 멈추지 않는다

  function throwAway({ meshes, darks, cover }) {
    for (const one of [...meshes, ...darks])
      one.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    cover.dispose();
  }

  function clear() {
    for (const one of [seen, shadow]) one.clear();
    if (now && kept.get(now.item) !== now) throwAway(now);
    now = null;
    U.uHat.value = null;
    U.uHatAt.value.set(0, 0, 0, 0);
  }

  /** 상품에 쓰는 그림들을 먼저 받는다 */
  async function fetchImages(item) {
    const names = [item.texture, item.bump ?? "weave.webp", item.shade, item.patch?.texture, item.letters].filter(Boolean);
    await Promise.all(
      names.map(async (name) => {
        if (images.has(name)) return;
        const texture = await loader.loadAsync(IMAGES + name);
        await texture.image.decode?.().catch(() => {}); // 미리 풀어 두지 않으면 처음 그릴 때 푸느라 화면이 멈춘다
        images.set(name, texture);
      }),
    );
  }
  const kit = {
    image(name, colored = true) {
      const one = images.get(name).clone();
      one.wrapS = one.wrapT = THREE.RepeatWrapping;
      one.anisotropy = 8;
      if (colored) one.colorSpace = THREE.SRGBColorSpace;
      one.needsUpdate = true;
      return one;
    },
  };

  /**
   * 화면과 그림자에 그릴 모자와, 털을 누르는 지도를 만든다. 나눠서 만든다(turns.js)
   * @param mine 잰 머리. 만드는 사이에 치수가 바뀌면 head가 비므로 따로 받는다
   */
  function* making(item, mine) {
    const parts = yield* MAKERS[item.kind](mine, item, kit);
    yield;
    // 머리뼈를 따라 움직이기 전, 바로 선 자세에서 잰다
    const top = Math.max(...parts.map(({ mesh }) => new THREE.Box3().setFromObject(mesh).max.y)),
      crown = mine.middle[1] + mine.reach([0, 1, 0]);
    const meshes = [],
      darks = [];
    for (const { mesh, soft } of parts) {
      meshes.push(mesh);
      mesh.traverse((o) => {
        o.frustumCulled = false;
        if (o.isMesh && !soft) {
          const dark = new THREE.Mesh(o.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
          dark.frustumCulled = false;
          darks.push(dark);
        }
      });
    }
    return { item, meshes, darks, cover: yield* coverMap(mine, parts), rise: top - crown > LOW * mine.scale ? top - crown : 0 };
  }

  function build() {
    clear();
    rise = 0;
    if (!worn) return;
    const { item } = worn;
    now = kept.get(item);
    if (!now) {
      head ??= measureHead(dog, fit);
      now = finish(making(item, head));
    }
    seen.add(...now.meshes);
    if (now.darks.length) shadow.add(...now.darks);
    rise = now.rise;
    U.uHat.value = now.cover;
    U.uHatAt.value.set(...head.middle, 1);
  }

  /** 씌울 모자를 고른다. outfit이 null이면 null */
  function pick(outfit) {
    if (!outfit) return null;
    const size = outfit.item.sizes?.find(({ sizeLabel }) => sizeLabel === outfit.sizeLabel),
      wanted = size?.headwear ?? outfit.item.headwear, // 옵션마다 모양이 다른 모자도 있다(기본꼬깔, 리본꼬깔)
      item = HEADWEAR.find(({ id }) => id === wanted);
    if (!item) throw new Error(`3D로 씌울 수 없는 모자: ${wanted}`);
    return item;
  }

  return {
    /**
     * @param outfit 입힐 상품(DogOutfit). item.headwear는 items.js의 id다. null이면 벗는다
     * @returns 썼으면 true, 그사이 다른 것을 골랐으면 false
     */
    async wear(outfit) {
      const mine = ++turn,
        item = pick(outfit);
      if (item) await fetchImages(item);
      if (mine !== turn) return false;
      worn = item && { productId: outfit.item.productId, item };
      build();
      redraw();
      return true;
    },
    /**
     * 곧 씌울 모자를 미리 만들어 두고, 치수가 바뀔 때까지 버리지 않는다. 한 번에 만들면 화면이 멈춰서 조금씩 나눠 만든다.
     * @param rest 밀린 장면을 그리게 잠깐 비켜 주는 함수
     * @returns 셰이더를 준비할 것들 [화면, 그림자]
     */
    async prepare(outfit, rest) {
      const item = pick(outfit);
      await fetchImages(item);
      while (!kept.has(item)) {
        const mine = fit;
        const measured = head ?? (await inTurns(measuringHead(dog, mine), rest));
        if (mine !== fit) continue; // 그사이 치수가 바뀌었으면 다시 잰다
        head = measured;
        const made = await inTurns(making(item, measured), rest);
        if (mine === fit && !kept.has(item)) kept.set(item, made);
        else throwAway(made);
      }
      const { meshes, darks } = kept.get(item);
      return [meshes, darks];
    },
    /** 모자가 머리 위로 솟은 높이(m). 챙 모자처럼 낮은 것은 0 */
    get rise() {
      return rise;
    },
    get wornId() {
      return worn?.productId ?? null;
    },
    setFit(f) {
      fit = f;
      head = null;
      const old = [...kept.values()];
      kept.clear();
      for (const one of old) if (one !== now) throwAway(one);
      if (worn) build();
    },
    /** 고개가 움직일 때마다. m = 머리뼈의 행렬(rigidOf) */
    follow(m) {
      for (const one of [seen, shadow]) {
        one.matrix.copy(m);
        one.matrixWorldNeedsUpdate = true;
      }
    },
    get head() {
      return (head ??= measureHead(dog, fit));
    },
    dispose() {
      turn++;
      clear();
      kept.forEach(throwAway);
      kept.clear();
      images.forEach((one) => one.dispose());
    },
  };
}

/** 머리 가운데에서 방향마다 모자 안쪽까지의 거리. 안 덮인 방향은 0 */
function* coverMap(head, parts) {
  const map = new Float32Array(WIDE * TALL),
    gap = GAP * Math.max(0.7, head.scale),
    put = (i, j, d) => {
      if (j < 0 || j >= TALL) return;
      const k = j * WIDE + ((i + WIDE) % WIDE);
      map[k] = map[k] ? Math.min(map[k], d) : d;
    };
  for (const { mesh, cover, line, wide } of parts) {
    if (cover) {
      const { position } = mesh.geometry.attributes,
        { index } = mesh.geometry,
        p = (i) => sub([position.getX(i), position.getY(i), position.getZ(i)], head.middle);
      for (let t = 0; t < index.count; t += 3) {
        if (t % 300 === 0) yield;
        const tri = [0, 1, 2].map((k) => p(index.getX(t + k))),
          size = Math.max(...[0, 1, 2].map((k) => len(sub(unit(tri[k]), unit(tri[(k + 1) % 3]))))),
          n = Math.max(1, Math.ceil((size * WIDE) / 5));
        for (let a = 0; a <= n; a++)
          for (let b = 0; b <= n - a; b++) {
            const q = tri[0].map((v, k) => (v * a + tri[1][k] * b + tri[2][k] * (n - a - b)) / n),
              [u, v] = spot(unit(q));
            put(Math.floor(u * WIDE), Math.floor(v * TALL), len(q) - gap);
          }
      }
    }
    if (line)
      for (let i = 1; i < line.length; i++)
        for (let k = 0; k < 6; k++) {
          const q = sub(add(line[i - 1], sub(line[i], line[i - 1]), k / 6), head.middle),
            d = len(q),
            [u, v] = spot(unit(q)),
            cell = (Math.PI / TALL) * d, // 한 칸의 폭(m)
            r = Math.ceil((wide + PRESSED) / cell);
          // 끈 밑의 털은 눌리고, 끈에서 멀어질수록 다시 일어난다
          for (let a = -r; a <= r; a++)
            for (let b = -r; b <= r; b++) {
              const off = Math.max(0, Math.hypot(a, b) * cell - wide);
              if (off < PRESSED) put(Math.floor(u * WIDE) + a, Math.floor(v * TALL) + b, d - gap + off * 0.7);
            }
        }
  }
  // 정수리 가까이는 한 칸이 아주 좁아서 띄엄띄엄 찍힌다. 양옆이 덮였으면 사이도 덮인 것으로 채운다
  for (let j = 0; j < TALL; j++) {
    const span = Math.min(WIDE / 2, Math.ceil(2.5 / Math.sin(((j + 0.5) / TALL) * Math.PI))),
      row = map.slice(j * WIDE, (j + 1) * WIDE),
      find = (i, step) => {
        for (let k = 1; k <= span; k++) if (row[(i + step * k + WIDE * 2) % WIDE]) return row[(i + step * k + WIDE * 2) % WIDE];
        return 0;
      };
    for (let i = 0; i < WIDE; i++) {
      if (row[i]) continue;
      const [a, b] = [find(i, -1), find(i, 1)];
      if (a && b) map[j * WIDE + i] = Math.min(a, b);
    }
  }
  if (parts.some(({ steep }) => steep)) calmWalls(map);
  const texture = new THREE.DataTexture(map, WIDE, TALL, THREE.RedFormat, THREE.FloatType);
  texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** 머리에서 비스듬히 보이는 벽(정자관)은 옆 칸과 거리가 크게 달라서 털이 벽을 뚫는다. 둘레에서 가장 가까운 값을 쓴다 */
function calmWalls(map) {
  const old = map.slice();
  for (let j = 0; j < TALL; j++)
    for (let i = 0; i < WIDE; i++) {
      if (!old[j * WIDE + i]) continue;
      const wide = Math.min(WIDE / 4, Math.ceil(NEAR / Math.sin(((j + 0.5) / TALL) * Math.PI)));
      for (let b = Math.max(0, j - NEAR); b <= Math.min(TALL - 1, j + NEAR); b++)
        for (let a = -wide; a <= wide; a++) {
          const v = old[b * WIDE + ((i + a + WIDE) % WIDE)];
          if (v) map[j * WIDE + i] = Math.min(map[j * WIDE + i], v);
        }
    }
}
