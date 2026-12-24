// 털과 꼬리를 움직여요. 계산은 그래픽 카드(GPU)가 해요.
//
// 털 한 가닥은 점 여러 개(steps)로 되어 있고, 파일에 뿌리부터 끝까지 순서대로 들어 있어요.
// 그래서 점 번호만 보면 어느 털의 어디쯤인지 알 수 있어요. 뿌리는 두고 끝으로 갈수록 많이 움직여요.
import * as THREE from "three";
import { dyno } from "@sparkjsdev/spark";

const BREEZE = 0.2;   // 털끝이 움직이는 거리 (털 길이의 20%쯤)
const WAG_SPEED = 1.6; // 1초에 꼬리가 왔다 갔다 하는 횟수
const WAG_SIZE = 0.42; // 꼬리 심지 끝이 움직이는 각도 (라디안, 약 24도)
const LAG = 0.9;       // 꼬리 털끝이 심지보다 늦게 따라오는 정도
const OWN_WAG = 0.75;  // 사진 속 꼬리를 그대로 흔들 때는 엉덩이가 덜 끌려가게 조금 작게 흔들어요.

const GLSL = dyno.unindent(`
  float furHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

  // 약한 바람. 가까운 털은 비슷하게, 먼 털은 다르게 움직여요.
  vec3 furWind(vec3 p, float time, vec3 forward) {
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
    float gust = 0.65 + 0.35 * sin(time * 0.6 + dot(p, vec3(2.0, 1.0, 1.5)));
    float a = 0.6 * sin(time * 1.9 + dot(p, vec3(7.0, 3.0, 5.0))) + 0.3 * sin(time * 3.1 + dot(p, vec3(-12.0, 9.0, 7.0))) + 0.12 * sin(time * 5.3 + dot(p, vec3(29.0, -19.0, 23.0)));
    float b = 0.6 * sin(time * 1.6 + dot(p, vec3(-5.0, 6.0, 8.0)) + 2.0) + 0.3 * sin(time * 2.7 + dot(p, vec3(10.0, 11.0, -8.0)) + 1.0);
    return gust * (a * side + 0.6 * b * forward + 0.25 * a * b * vec3(0.0, 1.0, 0.0));
  }

  vec3 furCore(vec3 a, vec3 b, vec3 c, vec3 d, float u) {
    float v = 1.0 - u;
    return v * v * v * a + 3.0 * v * v * u * b + 3.0 * v * u * u * c + u * u * u * d;
  }

  // 꼬리 심지의 u 지점이 흔들려서 옮겨 간 거리
  vec3 furWag(vec3 at, vec3 axis, vec2 wag, float u, float t) {
    float angle = wag.x * smoothstep(0.0, 0.3, u) * (0.45 + 0.55 * u) * sin(wag.y - 0.9 * u - ${LAG.toFixed(2)} * t);
    return quatVec(vec4(axis * sin(angle * 0.5), cos(angle * 0.5)), at) - at;
  }

  // 사진 속 꼬리를 그대로 흔들 때: 꼬리 끝일수록 많이 돌고, 엉덩이에 가까울수록 덜 돌아서 이음새가 안 생겨요.
  // area = [꼬리 길이, 앞으로 뻗은 거리, 뒤로 내린 꼬리면 1 (등 위로 솟은 꼬리면 0)]
  void furOwnTail(inout Gsplat splat, vec3 root, vec3 area, vec3 forward, vec3 axis, vec2 wag) {
    vec3 from = splat.center - root;
    float ahead = dot(from, forward);
    float on = area.z > 0.5 ? smoothstep(0.0, area.x, -ahead)
      : smoothstep(0.0, area.x, from.y) * (1.0 - smoothstep(area.y - 0.05, area.y, ahead));
    float angle = wag.x * ${OWN_WAG} * on * sin(wag.y - 0.9 * on);
    vec4 turn = vec4(axis * sin(angle * 0.5), cos(angle * 0.5));
    splat.center = root + quatVec(turn, from);
    splat.quaternion = quatQuat(turn, splat.quaternion);
  }

  // 점의 위치가 옮겨진 만큼 길쭉한 점의 방향도 같이 돌려요.
  void furMove(inout Gsplat splat, vec3 here, vec3 next, float steps) {
    vec3 part = quatVec(splat.quaternion, vec3(splat.scales.x / 0.62, 0.0, 0.0));
    vec3 bent = part + next - here;
    vec3 from = normalize(part), to = normalize(bent);
    vec4 turn = normalize(vec4(cross(from, to), 1.0 + dot(from, to)));
    splat.quaternion = quatQuat(turn, splat.quaternion);
    splat.scales.x *= min(length(bent) / length(part), 1.6);
    splat.center += here;
  }
`);

/**
 * mesh = 점들, forward = 강아지 앞쪽 방향 (화면 좌표)
 * steps = 털 한 가닥의 점 개수. 털이 아니면(몸 점) 비워요.
 * core = 새로 만든 꼬리일 때만: 꼬리 심지 점 4개 (꼬리 시작점 기준, 화면 좌표)
 * own = 사진 속 꼬리를 그대로 흔들 때만: { root: 꼬리 시작점 (화면 좌표), high: 꼬리 높이, ahead: 꼬리가 앞으로 뻗은 거리 }
 *       뒤로 내린 꼬리는 high, ahead 대신 behind: 뒤로 나온 거리
 */
export function createSway(mesh, { steps, forward, core, own }) {
  const breeze = dyno.dynoVec2(new THREE.Vector2(0, 0)); // [바람 크기, 시간]
  const wag = dyno.dynoVec2(new THREE.Vector2(0, 0));    // [흔드는 크기, 시간]
  const fixed = {
    forward: dyno.dynoConst("vec3", forward),
    axis: dyno.dynoConst("vec3", forward.clone().multiplyScalar(0.8).add(new THREE.Vector3(0, 0.6, 0)).normalize()),
  };
  (core ?? []).forEach((p, i) => { fixed[`core${i}`] = dyno.dynoConst("vec3", p); });
  if (own) {
    fixed.root = dyno.dynoConst("vec3", own.root);
    fixed.area = dyno.dynoConst("vec3", own.behind ? new THREE.Vector3(own.behind, 0, 1) : new THREE.Vector3(own.high, own.ahead, 0));
    if (own.behind) fixed.axis = dyno.dynoConst("vec3", new THREE.Vector3(0, 1, 0)); // 내린 꼬리는 좌우로 돌아요.
  }

  const strand = (i, o) => `
        float id = float(${i.gsplat}.index / ${steps});
        float t = float(${i.gsplat}.index % ${steps}) / ${(steps - 1).toFixed(1)};
        float t2 = t + ${(1 / (steps - 1)).toFixed(5)};
        float len = ${i.gsplat}.scales.x * ${((steps - 1) / 0.62).toFixed(3)};
        vec3 wind = furWind(${i.gsplat}.center, ${i.breeze}.y + furHash(id) * 0.5, ${i.forward}) * ${i.breeze}.x * len;
        vec3 here = wind * pow(t, 1.5), next = wind * pow(t2, 1.5);
        ${core ? `
        float u = pow((id + 0.5) / ${(mesh.packedSplats.numSplats / steps).toFixed(1)}, 0.75);
        vec3 at = furCore(${i.core0}, ${i.core1}, ${i.core2}, ${i.core3}, u);
        here += furWag(at, ${i.axis}, ${i.wag}, u, t);
        next += furWag(at, ${i.axis}, ${i.wag}, u, t2);` : ""}
        furMove(${o.gsplat}, here, next, ${steps.toFixed(1)});`;

  mesh.objectModifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const bend = new dyno.Dyno({
      inTypes: { gsplat: dyno.Gsplat, breeze: "vec2", wag: "vec2", ...Object.fromEntries(Object.keys(fixed).map((k) => [k, "vec3"])) },
      outTypes: { gsplat: dyno.Gsplat },
      globals: () => [GLSL],
      statements: ({ inputs: i, outputs: o }) => dyno.unindentLines(`
        ${o.gsplat} = ${i.gsplat};
        ${steps ? strand(i, o) : ""}
        ${own ? `furOwnTail(${o.gsplat}, ${i.root}, ${i.area}, ${i.forward}, ${i.axis}, ${i.wag});` : ""}
      `),
    });
    return { gsplat: bend.apply({ gsplat, breeze, wag, ...fixed }).gsplat };
  });
  mesh.updateGenerator();

  // 갑자기 켜지거나 멈추지 않고 서서히 바뀌어요.
  const dial = (uniform, full, speed) => ({
    on: false, size: 0, time: 0,
    step(seconds) {
      const goal = this.on ? full : 0;
      if (this.size === 0 && goal === 0) return false;
      this.size += (goal - this.size) * Math.min(1, seconds * 4);
      if (goal === 0 && this.size < full * 0.01) this.size = 0;
      this.time += seconds * speed;
      uniform.value.set(this.size, this.time);
      return true;
    },
  });
  const wind = dial(breeze, BREEZE, 1), tail = dial(wag, WAG_SIZE, WAG_SPEED * Math.PI * 2);
  return {
    sway(on) { wind.on = on && Boolean(steps); },
    wag(on) { tail.on = on && Boolean(core || own); },
    /** 지난 시간(초)만큼 움직여요. 다시 그려야 하면 true */
    step(seconds) {
      const moved = [wind.step(seconds), tail.step(seconds)].some(Boolean);
      if (moved) mesh.updateVersion();
      return moved;
    },
  };
}
