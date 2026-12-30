// 옷 밑의 털과 살이 옷 앞에 보이지 않게 막는다.
// 털을 미리 자르는 일(hair.js, hair-moves.js)은 몇 가지 자세에서만 볼 수 있어서, 그 사이의 자세에서는 털이 옷을 뚫을 수 있다.
// 그래서 장면마다 옷만 먼저 그려 보는 쪽에서의 깊이를 적어 두고, 옷 밑에서 자란 털이 그보다 앞에 있으면 옷 뒤로 물린다.
import * as THREE from "three";

const SIZE = 1024; // 깊이를 적는 그림의 가로와 세로

export const veilUniforms = () => ({
  uVeil: { value: null }, // 옷 겉면의 깊이
  uVeiled: { value: 0 }, // 옷을 입고 있으면 1, 모자를 머리에 쓴 옷이면 2
});

// at = 화면 자리(gl_Position), p = 그 점의 세계 자리. 바로 뒤(LIMIT 안)에 옷의 겉면이 있으면 그 옷의 뒤로 물린 깊이를 돌려준다.
// 훨씬 뒤에 있는 옷은 다른 곳의 옷이다(앞다리 뒤로 보이는 배 쪽 옷). 털은 점과 점 사이를 곧게 잇기 때문에 BEHIND만큼 더 물린다
export const VEIL_GLSL = /* glsl */ `
uniform highp sampler2D uVeil; uniform float uVeiled;
float veilGap(vec4 at) {   // 이 점에서 바로 뒤의 옷까지의 거리(m). 옷이 앞에 있으면 0보다 작고, 옷이 없으면 아주 크다
  vec2 uv = at.xy / at.w * .5 + .5; if (uv != clamp(uv, 0., 1.)) return 1e3;
  float z = texture(uVeil, uv).r; return z > .99999 ? 1e3 : projectionMatrix[3][2] / (z * 2. - 1. + projectionMatrix[2][2]) - at.w;
}
float veiled(vec4 at) {
  const float LIMIT = .04, BEHIND = .003; float gap = veilGap(at) + BEHIND * uFit.w;
  if (gap < 0. || gap > LIMIT * uFit.w) return at.z;
  float far = at.w + gap; return (projectionMatrix[2][2] * -far + projectionMatrix[3][2]) / far * at.w;
}`;

/**
 * @param U 강아지와 함께 쓰는 셰이더 값
 * @param material 옷의 깊이만 그리는 재질
 */
export function createVeil(U, material) {
  const scene = new THREE.Scene();
  let target = null; // 옷을 처음 입을 때 만든다
  return {
    /** 입은 옷. 벗었으면 null. hooded = 모자를 머리에 썼는지 */
    put(geometry, hooded = false) {
      scene.clear();
      U.uVeiled.value = geometry ? (hooded ? 2 : 1) : 0;
      if (!geometry) return;
      const mesh = new THREE.Mesh(geometry, material());
      mesh.frustumCulled = false;
      scene.add(mesh);
      if (target) return;
      const depthTexture = new THREE.DepthTexture(SIZE, SIZE, THREE.UnsignedIntType);
      target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthTexture });
      U.uVeil.value = depthTexture;
    },
    /** 화면을 그리기 전에 장면마다 부른다 */
    draw(renderer, camera) {
      if (!U.uVeiled.value) return;
      const old = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(old);
    },
    dispose() {
      target?.depthTexture.dispose();
      target?.dispose();
    },
  };
}
