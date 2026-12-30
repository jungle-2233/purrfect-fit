// 얇은 종이처럼 휘는 강아지 사진. 3D를 만드는 동안 도는 화면(paper-stage.js)과 3D가 뛰어나오는 장면(entrance.js)이 함께 쓴다.
import * as THREE from 'three';

const TALLEST = 340, WIDEST = 380, BEND = 30; // EmptyFloor.tsx의 그림 단위

/** 발이 y = 0에 있다. 앞뒤에 같은 그림이 보인다 */
export function makePaper(texture, material) {
  const { width: w, height: h } = texture.image, scale = Math.min(TALLEST / h, WIDEST / w), wide = w * scale, tall = h * scale;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide, tall, 24, 24), material), points = mesh.geometry.attributes.position, flat = points.array.slice();
  return {
    mesh, wide, tall,
    /** turn = 돈 바퀴 수, bend = 휘는 정도, duck = 위에서 눌려 몸을 숙인 정도, fold = 앞으로 넘어지는 각도(라디안) */
    pose(turn, bend = 1, duck = 0, fold = 0) {
      const a = turn * 2 * Math.PI;
      for (let i = 0; i < points.count; i++) {
        const x = flat[i * 3] / wide, y = flat[i * 3 + 1] / tall + 0.5, wave = 0.9 * y * Math.sin(2 * a - y * 3.2) + 1.3 * Math.abs(x) * Math.sin(2 * a + x * 4 + 1) + x * x * Math.cos(2 * a), th = 1.9 * duck * y; // 숙일 때는 위쪽일수록 많이 말린다
        const s = duck > 0.001 ? Math.sin(th) / (1.9 * duck) : y, c = duck > 0.001 ? (1 - Math.cos(th)) / (1.9 * duck) : 0; points.setXYZ(i, flat[i * 3], s * tall, BEND * bend * wave - c * tall);
      }
      points.needsUpdate = true; mesh.geometry.computeVertexNormals();
      mesh.rotation.set(fold, a - 0.22 * Math.sin(2 * a), 0.045 * bend * Math.sin(2 * a + 0.6), 'YXZ'); mesh.position.y = 6 * bend * (1 + Math.sin(2 * a));
    },
    dispose() { mesh.geometry.dispose(); material.dispose(); texture.dispose(); },
  };
}
