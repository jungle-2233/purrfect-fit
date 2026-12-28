// 털 카라, 모자의 털 테두리, 뽀글이처럼 털이 선 부품. 조각을 겉으로 조금씩 띄워 여러 겹 그리고, 겹마다 털이 있는 점만 남긴다.
import * as THREE from "three";
import { MARKED } from "./cloth-shader.js";

const MOST = 26; // 그리는 겹의 수. 털이 짧으면 덜 그린다

/**
 * @param sewn pack.js가 묶은 옷, parts = 그 조각들. part.fur = { mm 털 길이, perCm 1cm에 난 올 수, curl 0 곧은 털 ~ 1 뽀글한 털 }
 * @param like 같은 점을 쓰는 옷감의 geometry(dress.js)
 * @returns 겹마다 하나씩 그리는 geometry. 털이 선 부품이 없으면 null
 */
export function makeFur({ pos, index }, parts, like) {
  const furry = parts.filter(({ fur }) => fur);
  if (!furry.length) return null;
  const count = pos.length / 3,
    hair = new Float32Array(count * 4), // 조각 위의 자리(올의 수로 센다), 털 길이(m), 곱슬한 정도
    own = new Uint8Array(count);
  let first = 0;
  for (const part of parts) {
    const n = part.pos.length / 3,
      { fur, cols, rows } = part;
    if (fur) {
      const far = (a, b) => Math.hypot(...[0, 1, 2].map((k) => part.pos[a * 3 + k] - part.pos[b * 3 + k])),
        per = (fur.perCm ?? 9) * 100,
        x = [0],
        y = [0],
        every = (many, step) => Array.from({ length: Math.ceil(many / step) }, (_, k) => k * step);
      for (let j = 1; j < cols; j++) {
        const some = every(rows, 3);
        x.push(x[j - 1] + some.reduce((sum, i) => sum + far(i * cols + j, i * cols + j - 1), 0) / some.length);
      }
      for (let i = 1; i < rows; i++) {
        const some = every(cols, 7);
        y.push(y[i - 1] + some.reduce((sum, j) => sum + far(i * cols + j, (i - 1) * cols + j), 0) / some.length);
      }
      for (let v = 0; v < n; v++) {
        const [i, j] = [(v / cols) | 0, v % cols],
          bald = part.bald?.[v] ?? 0; // 솔기처럼 털이 눌린 자리
        hair.set([x[j] * per, y[i] * per, ((fur.mm ?? 6) / 1000) * (1 - bald), fur.curl ?? 0.3], (first + v) * 4);
        own[first + v] = 1;
      }
    }
    first += n;
  }
  const faces = [];
  for (let k = 0; k < index.length; k += 3) if (own[index[k]]) faces.push(index[k], index[k + 1], index[k + 2]);
  const geometry = new THREE.InstancedBufferGeometry().setIndex(faces);
  for (const name of ["position", "aNor", "aUv", "aEdge", "aBone", "aWgt", "aTint", "aFree"]) geometry.setAttribute(name, like.getAttribute(name));
  geometry.setAttribute("aHair", new THREE.BufferAttribute(hair, 4));
  geometry.instanceCount = Math.min(MOST, Math.max(12, Math.round(Math.max(...furry.map(({ fur }) => fur.mm ?? 6)) * 2)));
  return geometry;
}

/** @param posed 옷감의 점을 지금 자세로 옮기는 셰이더(cloth-shader.js의 POSED) */
export const furVert = (posed, layers) => /* glsl */ `
in vec4 aBone, aTint, aHair; in vec3 aWgt, aNor; in vec2 aUv, aEdge; in float aFree; out vec3 vN, vP; out vec2 vU; out vec4 vT; out vec3 vH; out float vL; out vec3 vR;
${posed}
void main() {
  vec3 p, n; posed(gl_VertexID, position, aNor, aBone.xyz, aWgt.xy, aWgt.z, aFree, p, n); n = normalize(n);
  float high = (float(gl_InstanceID) + .6) / ${layers.toFixed(1)}, len = aHair.z;
  p += n * len * high * (1. - .25 * high); p.y -= len * .34 * high * high;   // 끝으로 갈수록 무게로 처진다
  vN = n; vP = p; vU = aUv; vR = position; vT = aTint; vH = vec3(aHair.xy, high); vL = aHair.w * step(.0004, len) - step(len, .0004) * 9.;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
export const FUR_FRAG = /* glsl */ `
in vec3 vN, vP; in vec2 vU; in vec4 vT; in vec3 vH; in float vL; out vec4 o; uniform sampler2D uCloth;
${MARKED}
float rnd(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(rnd(i), rnd(i + vec2(1., 0.)), f.x), mix(rnd(i + vec2(0., 1.)), rnd(i + 1.), f.x), f.y); }
void main() {
  if (vL < -1.) discard;
  float h = vH.z; vec2 lean = vec2(soft(vH.xy * .16) - .5, soft(vH.xy * .16 + 31.) - .5), q = vH.xy + lean * h * mix(7., 3.5, vL);   // 올이 뭉쳐 이리저리 눕는다
  q += vL * h * 1.1 * vec2(sin(h * 9. + rnd(floor(vH.xy * .4)) * 6.), cos(h * 9. + rnd(floor(vH.xy * .4) + 7.) * 6.));
  vec2 id = floor(q), at = fract(q) - .5 - (vec2(rnd(id), rnd(id + 17.)) - .5) * .5; float tall = mix(.55, 1., rnd(id + 5.));
  if (h > tall || length(at) > .62 * sqrt(1. - h / tall) + .06) discard;
  vec3 c = vT.a > .25 ? vT.rgb : texture(uCloth, vU).rgb; vec3 alb = marked(c * c) * mix(.82, 1.16, rnd(id + 3.));
  vec3 N = normalize(normalize(vN) + vec3(lean.x, .25 * h, lean.y) * 1.1 + (vec3(rnd(id), rnd(id + 1.), rnd(id + 2.)) - .5) * .7), V = normalize(cameraPosition - vP);
  float s = lit(vP + normalize(vN) * .008 + uSun * .004, vec2(0.)); vec3 k = shade(alb, N, V, mix(.42, 1.08, sqrt(h)), s * .95);
  float low = max(0., min(k.r, min(k.g, k.b)) * uExposure); o = vec4(tone(k + (low < .04 ? sqrt(low / 6.25) - low : .04) / uExposure), 1.);
}`;
