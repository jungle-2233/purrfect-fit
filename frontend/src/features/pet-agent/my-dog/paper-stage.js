// 강아지 그림을 얇은 종이처럼 휘면서 돌린다. 앞뒤에 같은 그림이 보인다.
import * as THREE from "three";
import { makePaper } from "@/components/dog-3d/animated/paper.js";
import { VIEW_SCALE, VIEW_SIDE_SCALE } from "@/components/dog-3d/viewScale.js";

// 길이는 모두 EmptyFloor.tsx의 그림 단위다. 가운데가 [215, 215]이고, 칸 높이와 폭에 맞춰 같은 비율로 줄어든다.
const SIZE = 430;
const FEET_Y = 215 - 352; // 받침 위에 발이 닿는 높이(가운데 기준, 위가 +)
const BEHIND = 380; // 그림자는 도는 사진보다 늘 뒤에 있다
const FAR = 1900; // 멀리서 보아야 도는 동안 크기가 덜 달라진다
const TURN_SECONDS = 3.2;

export async function createPaperStage(box, picture) {
  const texture = await new THREE.TextureLoader().loadAsync(picture);
  texture.colorSpace = THREE.SRGBColorSpace;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  texture.anisotropy = 8;
  box.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(20, 1, 100, FAR * 2);
  camera.position.z = FAR;
  // 비스듬할 때만 조금 어두워진다. 정면에서는 사진 색 그대로다.
  const sun = new THREE.DirectionalLight(0xffffff, 0.35 * Math.PI);
  sun.position.set(0, 0, 1);
  scene.add(new THREE.AmbientLight(0xffffff, 0.65 * Math.PI), sun);

  const paper = makePaper(texture, new THREE.MeshLambertMaterial({ map: texture, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide }));
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(Math.min(paper.wide * 1.1, 300), 54),
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }),
  );
  shadow.position.set(0, FEET_Y + 8, -BEHIND);
  shadow.renderOrder = -1;
  const standing = new THREE.Group();
  standing.position.y = FEET_Y;
  standing.add(paper.mesh);
  scene.add(shadow, standing);

  let still = false;
  let turn = 0; // 지금까지 돈 바퀴 수
  let last = 0;

  function draw() {
    paper.pose(turn, still ? 0 : 1);
    shadow.scale.x = 0.35 + 0.65 * Math.abs(Math.cos(paper.mesh.rotation.y));
    renderer.render(scene, camera);
  }

  function tick(now) {
    if (last) turn = (turn + Math.min(now - last, 100) / 1000 / TURN_SECONDS) % 1;
    last = now;
    draw();
  }

  function run() {
    last = 0;
    renderer.setAnimationLoop(still || document.hidden ? null : tick);
    draw();
  }

  const watcher = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = box;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight);
    camera.aspect = clientWidth / clientHeight;
    const seen = Math.max(SIZE / VIEW_SCALE, SIZE / VIEW_SIDE_SCALE / camera.aspect); // 칸 높이에 들어오는 길이
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(seen / 2 / FAR));
    camera.updateProjectionMatrix();
    draw();
  });
  watcher.observe(box);
  document.addEventListener("visibilitychange", run);
  run();

  return {
    /** 지금까지 돈 바퀴 수. 3D 강아지가 뛰어넘는 장면이 이 모습에서 이어진다 */
    get turn() { return turn; },
    setStill(on) {
      still = on;
      if (on) turn = 0;
      run();
    },
    dispose() {
      watcher.disconnect();
      document.removeEventListener("visibilitychange", run);
      renderer.setAnimationLoop(null);
      paper.dispose();
      shadow.geometry.dispose();
      shadow.material.map.dispose();
      shadow.material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

function shadowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d");
  const fade = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, "rgba(60, 45, 35, 0.36)");
  fade.addColorStop(1, "rgba(60, 45, 35, 0)");
  context.fillStyle = fade;
  context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}
