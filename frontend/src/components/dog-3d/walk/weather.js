// 산책 모임 들판의 날씨: 비, 눈, 햇빛을 그리고 하늘과 땅의 빛깔을 바꾼다. 무슨 날씨인지는 서버가 알려 준다(backend/app/walks/weather.py).
// 떨어지는 자리는 모두 셰이더가 셈하고, 카메라 둘레에서만 내리게 해서 휴대폰에서도 가볍다.
import * as THREE from "three";
import { USUAL } from "../animated/field.js";

const CHANGE = 0.9; // 날씨가 바뀔 때 새 빛깔을 따라가는 빠르기(1초에)
const SUN = new THREE.Vector3(-0.55, 0.34, -0.76).normalize(); // 해가 있는 쪽

// 들판의 빛깔(field.js의 tint). 적지 않은 값은 평소 모습 그대로다
const LOOKS = {
  usual: {},
  clear: { low: [0.87, 0.955, 0.995], high: [0.33, 0.66, 0.95], light: [1.09, 1.05, 0.97], sun: 1, cloud: 0.8 },
  partly: { high: [0.46, 0.73, 0.94], light: [1.04, 1.02, 0.97], sun: 0.5, shade: 0.24, cloud: 1 },
  cloudy: { low: [0.81, 0.84, 0.855], high: [0.66, 0.71, 0.75], light: [0.86, 0.89, 0.9], haze: 0.15, cloud: 0.55 },
  fog: { low: [0.87, 0.885, 0.89], high: [0.81, 0.835, 0.845], light: [0.92, 0.94, 0.94], haze: 0.92, cloud: 0.1 },
  rain: { low: [0.7, 0.745, 0.775], high: [0.51, 0.565, 0.615], light: [0.75, 0.82, 0.83], haze: 0.4, cloud: 0.3 },
  snow: { low: [0.875, 0.9, 0.93], high: [0.75, 0.79, 0.845], light: [0.97, 0.99, 1.02], haze: 0.45, snow: 0.74, cloud: 0.3 },
};
const FALLS = { rain: { most: 1300, amounts: [0.3, 0.6, 1] }, snow: { most: 1500, amounts: [0.35, 0.65, 1] } }; // 가장 많이 내릴 때의 수와, 세기마다 그중 얼마나 내리는지

/** 서버가 알려 준 날씨를 { look 빛깔의 이름, fall 내리는 것, amount 내리는 양(0~1) }으로 바꾼다. 모르면 평소 모습이다 */
export function showOf(weather) {
  const sky = weather?.sky;
  if (sky in FALLS) return { look: sky, fall: sky, amount: FALLS[sky].amounts[weather.strength - 1] ?? 1 };
  if (!(sky in LOOKS)) return { look: "usual", fall: null, amount: 0 };
  const hasNoSun = !weather.isDay && (sky === "clear" || sky === "partly"); // 밤에 햇빛이 비치지 않게
  return { look: hasNoSun ? "usual" : sky, fall: null, amount: 0 };
}

const BOX = "vec3(9., 4.2, 9.)"; // 비와 눈이 내리는 상자(m, 보통 강아지)
const HASH = "float h11(float n) { return fract(sin(n * 78.233) * 43758.5453); }";
const HEAD = `in vec4 seed; uniform float uTime, uUnit, uAmount, uDot; uniform vec3 uEye, uAhead; out vec2 v; out float k; ${HASH}`;
const HIDE = "if (seed.w > uAmount) { gl_Position = vec4(2., 2., 2., 1.); return; }";
/** 상자 안에서 떨어지는 자리 p. 카메라가 움직여도 땅에서 본 자리는 그대로다. drift = 바람에 옆으로 밀리는 빠르기 */
const FALL = (speed, drift) => `float fast = ${speed} * (.85 + .3 * h11(seed.w + 3.)); vec3 box = ${BOX}, p = vec3(seed.x * box.x + uTime * ${drift}, 0., seed.y * box.z); vec2 mid = (uEye.xz + uAhead.xz * 3.2) / uUnit; p.y = fract(seed.z - uTime * fast / box.y) * box.y;`;
const WRAP = "p.xz += floor((mid - p.xz) / box.xz + .5) * box.xz; vec2 e = abs(p.xz - mid) / (box.xz * .5); k = (1. - smoothstep(.7, 1., max(e.x, e.y)));";

const RAIN = {
  // 빗줄기: 떨어지는 쪽으로 길쭉한 네모. 멀어도 한 점보다 가늘어지지 않게 하고, 그만큼 옅게 한다
  vertex: `${HEAD} void main() { ${HIDE} ${FALL("9.", "1.1")} ${WRAP}
    vec3 to = normalize(vec3(1.1, -fast, 0.)), at = p * uUnit, away = at - uEye; float far = length(away), wide = .0038 * uUnit, least = far * uDot; k *= min(1., wide / least) * smoothstep(.9, 2.6, far / uUnit); wide = max(wide, least);
    at += normalize(cross(to, away)) * position.x * wide - to * (position.y * .5 + .5) * .27 * uUnit * (.7 + .6 * h11(seed.w)); v = position.xy; gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.); }`,
  fragment: "in vec2 v; in float k; out vec4 o; void main() { o = vec4(.90, .94, .97, k * .62 * (1. - v.x * v.x) * smoothstep(1., -.6, v.y)); }",
};
const SPLASH = {
  // 땅에 떨어져 튀는 물: 퍼지며 옅어지는 고리
  vertex: `${HEAD} void main() { ${HIDE} float turn = uTime * 2.6 + seed.z, age = fract(turn), n = floor(turn); vec3 box = ${BOX}, p = vec3(h11(seed.x + n) * box.x, .045, h11(seed.y + n * 1.7) * box.z); vec2 mid = (uEye.xz + uAhead.xz * 3.2) / uUnit; ${WRAP}
    k *= (1. - age) * .8; p.xz += position.xy * (.012 + .042 * age); v = position.xy; gl_Position = projectionMatrix * viewMatrix * vec4(p * uUnit, 1.); }`,
  fragment: "in vec2 v; in float k; out vec4 o; void main() { float r = length(v); o = vec4(.93, .96, .98, k * smoothstep(.45, .8, r) * (1. - smoothstep(.85, 1., r))); }",
};
const SNOW = {
  // 눈송이: 흔들리며 천천히 내린다
  vertex: `${HEAD} void main() { ${HIDE} ${FALL(".62", ".16")} float a = uTime * (.6 + h11(seed.w + 1.)) + seed.z * 40.; p.xz += vec2(sin(a), cos(a * .8)) * .11; ${WRAP}
    vec4 at = viewMatrix * vec4(p * uUnit, 1.); float far = -at.z, size = (.010 + .013 * h11(seed.w + 2.)) * uUnit, least = far * uDot * 1.1; k *= min(1., size / least) * smoothstep(.35, 1., far / uUnit); at.xy += position.xy * max(size, least); v = position.xy; gl_Position = projectionMatrix * at; }`,
  fragment: "in vec2 v; in float k; out vec4 o; void main() { o = vec4(1., 1., 1., k * .95 * smoothstep(1., .35, length(v))); }",
};
const GLARE = {
  // 햇살: 해가 있는 쪽에서 화면으로 번지는 빛과 빛줄기
  vertex: "uniform vec2 uSpot; uniform float uAspect; out vec2 v; void main() { v = (position.xy - uSpot) * vec2(uAspect, 1.); gl_Position = vec4(position.xy, 0., 1.); }",
  fragment: `in vec2 v; out vec4 o; uniform float uSun, uTime; void main() { float r = length(v), a = atan(v.x, -v.y), rays = .5 + .5 * sin(a * 17. + uTime * .10) * sin(a * 7. - uTime * .07 + 1.3);
    float light = .85 * exp(-r * r * 7.) + .34 * exp(-r * 1.5) + .26 * rays * exp(-r * .95) * smoothstep(.05, .5, r); o = vec4(1., .955, .80, min(1., light) * uSun); }`,
};

const QUAD = [-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0];

/** @param parts { renderer, scene, camera, land(field.js가 만든 들판), redraw } */
export function createWeather({ renderer, scene, camera, land, redraw }) {
  const group = new THREE.Group(), U = { uTime: { value: 0 }, uUnit: { value: 1 }, uDot: { value: 0.001 }, uEye: { value: new THREE.Vector3() }, uAhead: { value: new THREE.Vector3() }, uSpot: { value: new THREE.Vector2() }, uAspect: { value: 1 }, uSun: { value: 0 } };
  const now = structuredClone(USUAL), falls = {}, point = new THREE.Vector3();
  let goal = showOf(null), isSet = false, isOver = false;
  scene.add(group);

  function meshOf({ vertex, fragment }, geometry, uniforms, blending = THREE.NormalBlending) {
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  }
  const quad = (geometry = new THREE.BufferGeometry()) => geometry.setAttribute("position", new THREE.Float32BufferAttribute(QUAD, 3)).setIndex([0, 1, 2, 1, 3, 2]);
  function drops(shader, count, uAmount) {
    const geometry = quad(new THREE.InstancedBufferGeometry());
    geometry.setAttribute("seed", new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, Math.random), 4));
    geometry.instanceCount = count;
    return meshOf(shader, geometry, { ...U, uAmount });
  }
  /** 처음 쓰는 것만 만들고, 셰이더를 미리 준비한 뒤에 보여 준다. 그래서 내리기 시작할 때 멈추지 않는다 */
  function make(name, build) {
    if (falls[name]) return;
    const uAmount = { value: 0 }, meshes = build(uAmount), made = (falls[name] = { uAmount, meshes, isReady: false });
    for (const mesh of meshes) mesh.visible = true; // 보이는 것만 준비된다
    const ready = renderer.compileAsync(group, camera, scene).catch(() => {}); // 못 하면 처음 그릴 때 준비한다
    for (const mesh of meshes) mesh.visible = false;
    ready.then(() => {
      made.isReady = true;
      if (!isOver) redraw();
    });
  }
  const makers = {
    rain: (amount) => [drops(RAIN, FALLS.rain.most, amount), drops(SPLASH, 260, amount)],
    snow: (amount) => [drops(SNOW, FALLS.snow.most, amount)],
    sun: () => {
      const glare = meshOf(GLARE, quad(), U, THREE.AdditiveBlending);
      glare.material.depthTest = false;
      return [glare];
    },
  };

  return {
    /** 서버가 알려 준 날씨 { sky, strength, isDay }. 모르면 null */
    set(weather) {
      goal = showOf(weather);
      if (goal.fall) make(goal.fall, makers[goal.fall]);
      if (LOOKS[goal.look].sun) make("sun", makers.sun);
      if (!isSet && weather) for (const key in USUAL) now[key] = wantOf(key); // 들어올 때는 처음부터 그 날씨다
      isSet ||= Boolean(weather);
      redraw();
    },
    /** 그리기 직전에. dots = 그림의 높이(점의 수), unit = 강아지 크기 */
    update(seconds, dots, unit) {
      const near = 1 - Math.exp(-seconds * CHANGE);
      for (const key in USUAL) {
        const want = wantOf(key);
        now[key] = Array.isArray(want) ? now[key].map((from, i) => from + (want[i] - from) * near) : now[key] + (want - now[key]) * near;
      }
      land.tint(now);
      U.uTime.value += seconds;
      U.uUnit.value = unit;
      U.uDot.value = 1 / (camera.projectionMatrix.elements[5] * dots); // 1m 앞에서 점 하나 크기의 절반
      U.uEye.value.copy(camera.position);
      camera.getWorldDirection(U.uAhead.value).setY(0).normalize();
      for (const name of ["rain", "snow"]) {
        const fall = falls[name];
        if (!fall?.isReady) continue;
        const { uAmount, meshes } = fall, want = goal.fall === name ? goal.amount : 0;
        uAmount.value += (want - uAmount.value) * near;
        for (const mesh of meshes) mesh.visible = uAmount.value > 0.004;
      }
      if (falls.sun?.isReady) shine();
    },
    dispose() {
      isOver = true;
      group.removeFromParent();
      for (const { geometry, material } of group.children) {
        geometry.dispose();
        material.dispose();
      }
    },
  };

  function wantOf(key) { return LOOKS[goal.look][key] ?? USUAL[key]; }

  /** 해가 카메라 앞에 있을 때만 햇살을 그린다. 해는 대개 화면 위쪽 바깥에 있어서, 그 가장자리에서 빛이 들어오게 한다 */
  function shine() {
    const facing = point.copy(SUN).setY(0).normalize().dot(U.uAhead.value), strength = now.sun * THREE.MathUtils.smoothstep(facing, 0.1, 0.8), [glare] = falls.sun.meshes;
    glare.visible = strength > 0.01;
    if (!glare.visible) return;
    point.copy(SUN).multiplyScalar(40).add(camera.position).project(camera);
    U.uSpot.value.set(point.x, Math.min(1.12, point.y));
    U.uAspect.value = camera.aspect;
    U.uSun.value = strength;
  }
}
