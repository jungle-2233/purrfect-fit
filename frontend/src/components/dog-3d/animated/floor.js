// 강아지가 서 있는 둥근 받침. 발밑 그림자는 dog.js가 그린다.
import * as THREE from "three";

// 받침 반지름을 1로 본 단면: [가운데에서 떨어진 거리, 높이]. EmptyFloor.tsx의 그림과 같은 모양이다.
const PLAIN = "#e7ded1"; // 받침의 원래 색
const EDGE = [[0, 0], [0.974, 0], [0.993, -0.007], [1, -0.026], [1, -0.087]];

/** 털·눈에 쓰는 조명과 섞이지 않게 받침만 따로 그리는 장면 */
export function createFloor() {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 1.1);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc4bdb4, 2.5), sun);

  const points = EDGE.map(([x, y]) => new THREE.Vector2(x, y)).reverse();
  const plate = new THREE.Mesh(
    new THREE.LatheGeometry(points, 96),
    new THREE.MeshLambertMaterial({ color: PLAIN, toneMapped: false, transparent: true }),
  );
  scene.add(plate);

  const goal = new THREE.Color(PLAIN);

  return {
    scene,
    /** 받침을 이 색으로 서서히 바꾼다. null이면 원래 색 */
    tint(color) { goal.set(color ?? PLAIN); },
    update(dt) { plate.material.color.lerp(goal, 1 - Math.exp(-dt / 0.16)); },
    place(radius, z) {
      plate.scale.setScalar(radius);
      plate.position.z = z;
    },
    /** 들판에서 돌아올 때 서서히 나타나는 정도(0~1) */
    show(k) { plate.material.opacity = k; },
    /** 빛은 늘 보는 쪽 위에서 온다. 배를 볼 때는 받침을 치운다. */
    lookFrom(camera, target) {
      sun.position.copy(camera.position).sub(target).normalize().multiplyScalar(0.7);
      sun.position.y += 1;
      plate.visible = camera.position.y > 0;
    },
    dispose() {
      plate.geometry.dispose();
      plate.material.dispose();
      sun.dispose();
    },
  };
}
