// 화면을 가로질러 뛰어가 버튼 속으로 쏙 들어가는 강아지. 작은 캔버스 하나를 길을 따라 옮긴다.
// 언제 부를지와 말풍선은 features/pet-agent/miss-you/가 정한다.
import * as THREE from 'three';
import { clamp, during, mix, step } from './acts.js';
import { loadDog } from './dog.js';
import { createEnvironment } from './environment.js';

const BOX = [2.0, 1.75];        // 칸의 폭과 높이(강아지 길이의 배수). 뛰어오를 때와 꼬리가 잘리지 않을 만큼
const FOOT = 0.20;              // 칸 아래에서 발까지의 높이(칸 높이의 비율)
const LEAP = 0.62;              // 마지막에 버튼으로 뛰어드는 시간(초)
const TOWARD = 0.42;            // 옆모습에서 카메라 쪽으로 얼굴을 돌린 각도(라디안)
const LEVEL = 1;                // 작게 보여서 털이 적어도 된다. 상품을 보는 화면이 느려지지 않게 한다

/** 점들을 부드럽게 잇고 길이로 나눈 길 */
function makePath(points) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal'), long = curve.getLength();
  return { long, at: d => { const p = curve.getPointAt(clamp(d / long)); return [p.x, p.y]; }, slope: d => { const t = curve.getTangentAt(clamp(d / long)); return Math.atan2(t.y, t.x); } };
}

/**
 * @param {HTMLElement} host 화면에 고정된 빈 칸. 캔버스를 넣고 옮긴다
 * @param {{ baseUrl: string, size: object, look: object | null, outfit?: object | null, length: number, signal: AbortSignal }} options length = 화면에서 강아지 길이(px)
 */
export async function createRunBy(host, { baseUrl, size, look, outfit = null, length, signal }) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(16, BOX[0] / BOX[1], 0.05, 50), environment = createEnvironment(renderer), key = new THREE.DirectionalLight('#fff4e4', 1.6);
  renderer.setPixelRatio(2); renderer.toneMapping = THREE.NeutralToneMapping; renderer.setSize(length * BOX[0], length * BOX[1]); scene.environment = environment.texture; scene.environmentIntensity = 0.8; key.position.set(0.45, 0.7, 0.55); scene.add(key);
  let dog = null, stopped = false;
  const dispose = () => { if (stopped) return; stopped = true; renderer.setAnimationLoop(null); dog?.dispose(); environment.dispose(); key.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); };
  signal.addEventListener('abort', dispose, { once: true });
  try { dog = await loadDog(renderer, baseUrl, signal, LEVEL); } catch (error) { dispose(); throw error; }
  if (stopped) { dog.dispose(); return null; }
  scene.add(dog.group); dog.setFit(size); dog.setLook(look); if (outfit) await dog.wear(outfit).catch(() => {}); if (stopped) return null;

  // 칸의 폭 = 강아지 길이 × BOX[0]. 조금 위에서 옆을 본다
  const m = dog.motion, tall = dog.length * BOX[1], far = tall / 2 / Math.tan(camera.fov / 2 * Math.PI / 180), mid = tall * (0.5 - FOOT), up = 0.20; dog.setDisc(9);
  camera.position.set(0, mid + Math.sin(up) * far, Math.cos(up) * far); camera.lookAt(0, mid, 0);
  m.at.yaw = Math.PI / 2 - TOWARD; m.at.x = -dog.feetZ * Math.sin(m.at.yaw); m.at.z = -dog.feetZ * Math.cos(m.at.yaw); m.roams = true; m.panting = true; m.play('walk'); m.left = 1e9; m.walk = 1; m.run = 1; m.wantRun = true;
  let leap = 0;
  m.extra = P => { // 버튼으로 뛰어들 때 몸을 쭉 편다
    P.turn('neck1', -9); P.turn('head', 6, -16); P.excited = 1; P.jaw += 8; if (!leap) return; const k = during(0, 0.25, 0.8, 1, leap); P.turn('pelvis', mix(-20, 26, leap)); P.eachFoot((q, front) => { q.z += (front ? 0.045 : -0.045) * k; q.y += 0.02 * k; q.tilt += (front ? -6 : 40) * k; q.toe += (front ? 16 : 60) * k; }); P.flap[0] += 26 * k; P.flap[1] += 26 * k;
  };
  renderer.domElement.style.display = 'block'; host.append(renderer.domElement); const pixels = length / dog.length, foot = [length * BOX[0] / 2, length * BOX[1] * (1 - FOOT)];

  return {
    /**
     * 발이 points를 따라가다가 마지막 점(버튼 가운데)으로 뛰어든다. onMove({ along: 달려온 정도, leap: 뛰어드는 정도 })로 말풍선을 맞춘다
     * @param {[number, number][]} points
     * @param {{ onMove?: (at: { along: number, leap: number }) => void, onEnter?: () => void }} on
     */
    run(points, { onMove, onEnter }) {
      const goal = points.at(-1), path = makePath(points.slice(0, -1)); let gone = 0, last = 0, t = 0, tilt = 0;
      return new Promise(resolve => {
        signal.addEventListener('abort', resolve, { once: true });
        renderer.setAnimationLoop(now => {
          const dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now; let x, y, small = 1;
          if (gone < path.long) { gone += m.pace * pixels * dt; [x, y] = path.at(gone); const want = clamp(path.slope(gone) * 0.75, -0.3, 0.3); tilt += (want - tilt) * (1 - Math.exp(-dt * 9)); }
          else { // 포물선으로 뛰어들며 작아진다
            t += dt / LEAP; leap = clamp(t); m.wantRun = false; const [a, b] = path.at(path.long), high = length * 0.55; x = mix(a, goal[0], leap); y = mix(b, goal[1], leap ** 1.5) - high * 4 * leap * (1 - leap) * (1 - 0.35 * leap); small = mix(1, 0.16, step(0.4, 1, leap)); tilt += (mix(-0.35, 0.9, leap) - tilt) * (1 - Math.exp(-dt * 12)); y += length * 0.30 * leap; dog.setDisc(0); renderer.domElement.style.opacity = 1 - step(0.86, 1, leap);
          }
          dog.update(dt, camera, renderer.domElement.height); renderer.render(scene, camera);
          host.style.transform = `translate(${x - foot[0]}px, ${y - foot[1]}px)`; renderer.domElement.style.transformOrigin = `${foot[0]}px ${foot[1] - length * 0.3}px`; renderer.domElement.style.transform = `rotate(${tilt}rad) scale(${small})`;
          onMove?.({ along: clamp(gone / path.long), leap });
          if (leap >= 1) { renderer.setAnimationLoop(null); onEnter?.(); resolve(); }
        });
      });
    },
    dispose,
  };
}
