import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

/** 눈과 코에 비치는 방 안 풍경 */
export function createEnvironment(renderer) {
  const maker = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const target = maker.fromScene(room, 0.04);
  room.dispose();
  maker.dispose();
  return target;
}
