// 3D가 다 만들어졌을 때: 돌던 사진이 멈춰 서면, 그 뒤에서 강아지가 사진을 뛰어넘어 나온다.
import * as THREE from 'three';
import { clamp, during, mix, step } from './acts.js';
import { makePaper } from './paper.js';

const PLATE = 209; // 받침 반지름(EmptyFloor.tsx의 그림 단위)
const T = { stop: 1.0, crouch: 1.05, jump: 1.45, land: 2.12, bow: 2.5, turn: 3.0, end: 3.7 };

export async function makeEntrance(picture, turn, { scene, camera, motion, radius, feetZ }) {
  const texture = await new THREE.TextureLoader().loadAsync(picture); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
  const paper = makePaper(texture, new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, toneMapped: false })), group = new THREE.Group(), unit = radius / PLATE; group.add(paper.mesh); group.scale.setScalar(unit); scene.add(group);
  const face = Math.atan2(camera.position.x, camera.position.z - feetZ), out = new THREE.Vector3(Math.sin(face), 0, Math.cos(face)); group.rotation.y = face;
  const spins = Math.ceil(turn + 0.55), tall = paper.tall * unit, m = motion.scale; let t = 0;
  const put = d => group.position.copy(out).multiplyScalar(d).add(new THREE.Vector3(0, 0, feetZ));
  return {
    pose(P, dt) {
      t += dt; const k = clamp(t / T.stop), at = motion.at, air = clamp((t - T.jump) / (T.land - T.jump)), up = 4 * air * (1 - air);
      // 사진: 천천히 멈추며 뒤로 물러나고, 강아지가 넘을 때 납작 숙였다가, 앞으로 팔랑 넘어지며 사라진다
      const ease = 1 - (1 - k) ** 2.2, duck = during(T.jump - 0.12, T.jump + 0.2, T.land - 0.2, T.land + 0.12, t), gone = step(T.land + 0.1, T.land + 0.75, t);
      paper.pose(mix(turn, spins, ease), 1 - 0.75 * ease + 0.6 * gone, 0.12 * duck, 0); put(mix(0.36, -0.10, step(0.1, 1, k)) * radius - gone * radius * 0.35); paper.mesh.material.opacity = 1 - gone; paper.mesh.material.alphaTest = 0.35 * (1 - gone); { const s = unit * (1 - 0.35 * gone); group.scale.set(s * (1 + 0.16 * duck), s * (1 - 0.52 * duck), s); }
      // 강아지: 사진 뒤에 웅크렸다가 카메라 쪽으로 뛰어오른다
      const from = -1.55 * radius, d = mix(from, 0, air), turnBack = step(T.bow, T.turn, t); at.x = out.x * d; at.z = out.z * d; at.yaw = face * (1 - turnBack); motion.hidden = t < T.jump - 0.03; motion.roams = true;
      const crouch = during(T.crouch, T.jump - 0.1, T.jump - 0.02, T.jump + 0.06, t), land = during(T.land - 0.03, T.land + 0.07, T.land + 0.1, T.land + 0.38, t);
      P.lift += up * (tall * 0.50) / m; P.y -= 0.045 * crouch + 0.050 * land; const nose = air > 0 && air < 1 ? mix(-24, 20, air) * Math.min(1, up * 2.2) : 0; P.turn('pelvis', nose); P.turn('neck1', -nose * 0.35 + 6 * land); P.turn('head', -nose * 0.4 + 4 * land);
      P.eachFoot((q, front) => { q.y += (front ? 0.030 : 0.018) * up; q.z += (front ? 0.030 : -0.040) * up; q.tilt += (front ? -8 : 46) * up; q.toe += (front ? 20 : 70) * up; }); P.flap[0] += 34 * up * (air > 0.45 ? 1 : -0.3); P.flap[1] += 34 * up * (air > 0.45 ? 1 : -0.3); P.jaw += 15 * step(T.jump, T.jump + 0.2, t); P.tongue += 0.85 * step(T.jump + 0.1, T.jump + 0.3, t); P.excited = step(T.land, T.land + 0.2, t);
      if (t > T.bow && t < T.turn) { const s = Math.sin(Math.PI * 4 * (t - T.bow) / (T.turn - T.bow)); P.feet.fL.y += 0.016 * Math.max(0, s); P.feet.hR.y += 0.014 * Math.max(0, s); P.feet.fR.y += 0.016 * Math.max(0, -s); P.feet.hL.y += 0.014 * Math.max(0, -s); }
      return t >= T.end;
    },
    /** 뛰어오를 때 화면 밖으로 나가지 않게 물러나는 정도(0~1) */
    get back() { return during(T.stop - 0.5, T.jump, T.land, T.bow + 0.3, t); },
    get landed() { return t > T.land; },
    /** 사진의 네 모서리를 알려 준다. 화면을 얼마나 넓게 그릴지 정할 때 쓴다 */
    eachCorner(add) { for (const x of [-0.5, 0.5]) for (const y of [0, 1.05]) add(new THREE.Vector3(x * paper.wide, y * paper.tall, 0).applyMatrix4(group.matrixWorld), 0); },
    dispose() { group.removeFromParent(); paper.dispose(); },
  };
}
