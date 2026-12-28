// 강아지 발밑의 둥근 테두리와 "돌려 볼 수 있다"는 화살표. 발밑 그림자는 dog.js가 그린다.
import * as THREE from "three";

// 받침 반지름을 1로 본 값. EmptyFloor.tsx의 그림과 같은 모양이다.
const RING = { thick: 0.006, color: 0xcdbfb2 };
const ARROW = { thick: 0.0095, color: 0x4a2f27, from: 52, to: 20, head: 0.075 }; // from, to: 오른쪽 화살표의 시작과 끝 각도. 앞이 90도다
const D2R = Math.PI / 180;

/** 털·눈에 쓰는 조명과 섞이지 않게 받침만 따로 그리는 장면 */
export function createFloor() {
  const scene = new THREE.Scene();
  const plate = new THREE.Group();
  scene.add(plate);

  const paint = (geometry, color) => plate.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, toneMapped: false })));
  const curve = (points, color, thick) =>
    paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, thick, 8), color);

  paint(new THREE.TorusGeometry(1, RING.thick, 8, 128).rotateX(Math.PI / 2), RING.color);
  for (const side of [1, -1]) {
    const at = (degree) => new THREE.Vector3(side * Math.cos(degree * D2R), 0.004, Math.sin(degree * D2R));
    const tip = at(ARROW.to);
    // 아래로 향한 획은 앞으로도 뻗어 있어서, 옆에서 봐도 위에서 봐도 화살촉으로 보인다
    const strokes = [[-1, 0.1, 0], [-0.4, -0.65, 0.65]];
    curve(Array.from({ length: 12 }, (_, i) => at(ARROW.from + ((ARROW.to - ARROW.from) * i) / 11)), ARROW.color, ARROW.thick);
    for (const [x, y, z] of strokes) {
      const end = new THREE.Vector3(side * x, y, z).multiplyScalar(ARROW.head).add(tip);
      curve([tip, end], ARROW.color, ARROW.thick);
    }
  }

  return {
    scene,
    place(radius, z) {
      plate.scale.setScalar(radius);
      plate.position.z = z;
    },
    /** 화살표는 늘 보는 쪽 앞에 온다. 배를 볼 때는 받침을 치운다. */
    lookFrom(camera, target) {
      plate.rotation.y = Math.atan2(camera.position.x - target.x, camera.position.z - target.z);
      plate.visible = camera.position.y > 0;
    },
    dispose() {
      for (const { geometry, material } of plate.children) {
        geometry.dispose();
        material.dispose();
      }
    },
  };
}
