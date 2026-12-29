// 점검용 화면. 서버(browser.py)가 시키는 일을 하나씩 한다: 사이트처럼 사진 줄이기, 사이트와 같은 코드로 강아지 찍기.
import * as THREE from "three";
import { loadDog, LEVELS } from "/src/components/dog-3d/animated/dog.js";
import { createEnvironment } from "/src/components/dog-3d/animated/environment.js";
import { fitPos } from "/src/components/dog-3d/animated/fit.js";
import { createFloor } from "/src/components/dog-3d/animated/floor.js";

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.autoClear = false;
document.body.append(renderer.domElement);
const environment = createEnvironment(renderer);
const floor = createFloor();
const radians = THREE.MathUtils.degToRad;

/** frontend/src/lib/photo.ts의 shrinkPhoto와 같다 */
async function shrink({ url }) {
  const photo = new Image();
  photo.src = url;
  await photo.decode();
  const scale = Math.min(1, 1280 / Math.max(photo.naturalWidth, photo.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(photo.naturalWidth * scale);
  canvas.height = Math.round(photo.naturalHeight * scale);
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(photo, 0, 0, canvas.width, canvas.height);
  return [canvas.toDataURL("image/jpeg", 0.8)];
}

/** dog-stage.js와 같은 조명으로 강아지를 여러 방향에서 찍는다. 방향마다 [사이트 구도] 또는 [사진을 찍은 카메라] */
async function shoot({ url, size, shots }) {
  const scene = new THREE.Scene();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.8;
  const key = new THREE.DirectionalLight("#fff4e4", 1.6);
  key.position.set(0.45, 0.7, 0.55);
  scene.add(key);
  const dog = await loadDog(renderer, url);
  await dog.loadAll();
  dog.setFit(size ?? {});
  dog.setLook(null);
  dog.setLevel(LEVELS.length - 1);
  scene.add(dog.group);
  dog.motion.play(null);
  dog.motion.calmSway();
  for (let i = 0; i < 60; i++) dog.motion.update(1 / 30);
  const flat = dog.group.children.filter((mesh) => mesh.geometry?.type === "PlaneGeometry"); // 바닥 그림자
  const pictures = [];
  for (const shot of shots) {
    const { width, height } = shot;
    renderer.setSize(width, height);
    renderer.clear();
    const camera = shot.axes ? fromPhoto(shot, dog.setLook(null)) : around(shot, dog);
    camera.updateMatrixWorld(true);
    flat.forEach((mesh) => (mesh.visible = !!shot.floor));
    dog.update(0.001, camera, height * (shot.zoom ?? 1));
    renderer.setClearColor(shot.floor ? 0xf6f1ea : 0xffffff, shot.floor ? 1 : 0);
    renderer.clear();
    if (shot.floor) {
      floor.lookFrom(camera, camera.userData.target);
      renderer.render(floor.scene, camera);
      renderer.clearDepth();
    }
    renderer.render(scene, camera);
    pictures.push(renderer.domElement.toDataURL("image/png"));
  }
  const { fit, length } = dog;
  dog.dispose();
  key.dispose();
  return [...pictures, JSON.stringify({ length, fit })];
}

function around({ yaw, pitch, width, height, zoom = 1 }, dog) {
  const grow = THREE.MathUtils.clamp(dog.length / 0.56, 0.5, 1.1), radius = (dog.length * 0.62) / grow;
  const camera = new THREE.PerspectiveCamera(20, width / height, 0.05, 50);
  const target = new THREE.Vector3(0, radius * 0.502, dog.feetZ);
  camera.zoom = 0.8 * zoom;
  camera.position.setFromSphericalCoords(radius / Math.sin(radians(10)), Math.PI / 2 - radians(pitch), radians(yaw)).add(target);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  camera.userData.target = target;
  dog.setDisc(radius);
  floor.place(radius, dog.feetZ);
  return camera;
}

/** 사진을 찍은 카메라. axes = 사진의 오른쪽·아래·앞, at = 카메라 자리, focal = 초점(px) */
function fromPhoto({ axes, at, focal, photoWidth, photoHeight }, fit) {
  const middle = fitPos(fit, [0, 0.33, 0.2]), k = fit.scale * fit.head, v = (a) => new THREE.Vector3(...a);
  const camera = new THREE.PerspectiveCamera((2 * Math.atan(photoHeight / 2 / focal) * 180) / Math.PI, photoWidth / photoHeight, 0.01, 8);
  camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(v(axes[0]), v(axes[1]).negate(), v(axes[2]).negate()));
  camera.position.set(...at.map((x, i) => x * k + middle[i] - k * [0, 0.33, 0.2][i]));
  return camera;
}

for (;;) {
  const job = await (await fetch("/next")).json();
  if (job.kind === "stop") break;
  let answer;
  try {
    answer = await { shrink, shoot }[job.kind](job);
  } catch (error) {
    answer = { error: String(error?.stack ?? error) };
  }
  await fetch(`/done/${job.id}`, { method: "POST", body: JSON.stringify(answer) });
}
