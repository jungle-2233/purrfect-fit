// 들판 나들이: 강아지를 뒤따라가는 카메라와 들판을 맡는다. 뛰어다니는 동작은 play.js의 roam이 한다.
import * as THREE from "three";

// 길이는 모두 보통 강아지 기준(m)이고, 강아지 크기(motion.scale)만큼 늘리거나 줄인다.
const LENS = 34; // 세로로 보이는 각도
const BEHIND = 2.5; // 강아지에서 카메라까지
const ABOVE = 0.78; // 카메라 높이
const LOOK = 0.3; // 바라보는 높이. 낮출수록 하늘이 많이 보인다
const FOLLOW = 3.2; // 강아지를 따라가는 빠르기

/** @param {{ scene, camera, dog, play, field: typeof import("./field.js").createField }} parts */
export function createOuting({ scene, camera, dog, play, field }) {
  const land = field(scene);
  const lens = camera.fov;
  const at = new THREE.Vector3();
  const { motion } = dog;
  camera.fov = LENS;
  land.group.visible = true;
  play.roam(true, land.mark);
  at.set(motion.at.x * 0.4, 0, motion.at.z);

  return {
    fitLens() {
      camera.zoom = Math.min(1, camera.aspect * 1.15); // 세로로 긴 화면에서는 뒤로 물러난 만큼 넓게 본다
      camera.updateProjectionMatrix();
    },
    update(seconds) {
      const unit = motion.scale;
      const ease = 1 - Math.exp(-seconds * FOLLOW);
      at.x += (motion.at.x - at.x) * ease;
      at.z += (motion.at.z - at.z) * ease;
      camera.position.set(at.x, ABOVE * unit, at.z + BEHIND * unit);
      camera.lookAt(at.x, LOOK * unit, at.z);
      camera.updateMatrixWorld();
      land.update(seconds, camera, motion.at, unit);
    },
    dispose() {
      play.roam(false);
      land.dispose();
      camera.fov = lens;
    },
  };
}
