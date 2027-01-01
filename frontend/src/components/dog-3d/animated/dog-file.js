// 강아지 파일(dog.bin)을 읽는다. 화면에 그리는 곳(dog.js)과 옷만 미리 만드는 일꾼(clothes/early.js)이 함께 쓴다.
import { gatherOf } from './ears.js';
import { Motion } from './motion.js';

// 품종마다 다른 값. 강아지 파일의 머리말 breed에 들어 있고, 없으면 처음 만든 말티푸(curly-white)의 값을 쓴다.
// reach = 털 한 올의 최대 길이(m), cm = 치수를 모를 때 쓰는 크기, ratios = 품종의 다리·머리·주둥이·꼬리 비율, rise = 목이 긴 품종의 머리를 옮기는 거리(위로, 앞으로, m), jawShut = 입을 다무는 각도,
// earUp = 선 귀, earSwing = 귀가 흔들리는 정도, coatRef = 털 색의 평균 밝기, wag = 꼬리 흔드는 폭, tongue·mouth = 혀가 시작하는 자리와 바닥에 닿는 입의 자리, nose = 코 색
const FIRST_DOG = { reach: 0.12, cm: null, ratios: {}, rise: [0, 0], jawShut: -11.5, earUp: false, earSwing: 1, coatRef: 0.84, wag: 1, tongue: [0, 0.2836, 0.238], mouth: [0, 0.272, 0.285], tongueSize: 1, nose: '#1b1718' };

/** 로그인이 만료됐으면 새로 받고 한 번 더 받는다. 드문 일이라 그때만 불러온다 */
async function load(url, options) {
  const res = await fetch(url, options);
  return res.status === 401 ? (await import('@/lib/apiClient')).fetchWithLogin(url, options) : res;
}

/** @param base dog.bin이 있는 폴더 주소. "/"로 끝난다 */
export async function readDog(base, signal) {
  const url = base + 'dog.bin', res = await load(url, { signal }); if (!res.ok) throw new Error(`${url}: ${res.status}`);
  let blob = await res.blob(); const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (head[0] === 0x1f && head[1] === 0x8b) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
  const buf = await blob.arrayBuffer(), n = new DataView(buf).getUint32(0, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), T = { float32: Float32Array, uint32: Uint32Array, uint16: Uint16Array, uint8: Uint8Array, int8: Int8Array };
  const a = {}; for (const [k, [ty, off, len]] of Object.entries(meta.arrays)) a[k] = new T[ty](buf, 4 + n + off, len); return { meta, a };
}

export const breedOf = (meta) => ({ ...FIRST_DOG, ...meta.breed });

/** 이 품종의 뼈대 */
export function motionOf({ meta, a }, breed) {
  const motion = new Motion(meta.bones);
  motion.jawShut = breed.jawShut; motion.wagScale = breed.wag; motion.earSwing = breed.earSwing; motion.nod = breed.nod ?? 0;   // nod: 서 있을 때 고개를 숙이는 각도
  if (!breed.earUp) motion.earGather = ['earL', 'earR'].map(n => { const i = motion.names.indexOf(n); return gatherOf({ pos: a.sPos, nor: a.sNor, bone: a.sBone, wgt: a.sWgt }, i, meta.bones[i].at); });
  return motion;
}
