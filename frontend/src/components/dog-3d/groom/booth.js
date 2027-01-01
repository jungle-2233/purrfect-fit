// 사진 찍는 곳. 고를 수 있는 컷을 무대의 강아지와 똑같은 강아지에게 하나씩 해 보고, 카드에 넣을 작은 그림을 찍는다.
// 무대의 강아지는 그대로 있고, 똑같은 강아지는 가벼운 털(7만 올)로 불러와 다 찍으면 치운다.
import * as THREE from "three";
import { loadDog } from "../animated/dog.js";
import { CUTS } from "./cuts.js";

const PX = 288; // 그림 한 변. 카드는 100~150px이라 화면이 촘촘한 기기에서도 또렷하다
const LIGHT = 1; // 털을 그리는 단계(dog.js의 LEVELS)
// 찍는 쪽: turn [좌우 각도, 위아래 각도], least = 적어도 머리 반지름의 몇 배까지 담을지. 컷끼리 머리 크기를 견줄 수 있게 한다
const VIEWS = {
  face: { turn: [16, 4], least: 2.05 },
  side: { turn: [52, 4], least: 2.2 },
  body: { turn: [48, 9], least: 0 },
  rear: { turn: [152, 12], least: 0 },
};
const isWhole = (view) => view === "body" || view === "rear"; // 온몸을 담는 그림인지
const MARGIN = 1.05; // 그림 둘레의 빈틈
const BEHIND = 3.4; // 얼굴 그림에는 머리에서 이만큼(머리 반지름의 배) 뒤까지만 그린다. 머리 뒤로 꼬리가 솟아 보이지 않게
const rad = THREE.MathUtils.degToRad;

/**
 * @param stage { renderer, environment, key 무대의 조명, refresh 무대를 바로 다시 그리는 함수 }
 * @param dog { baseUrl, size, look } 무대의 강아지를 불러온 그대로
 */
async function openBooth({ renderer, environment, key, refresh }, { baseUrl, size, look }, signal) {
  const twin = await loadDog(renderer, baseUrl, signal, LIGHT, false);
  const scene = new THREE.Scene(), light = key.clone(), camera = new THREE.PerspectiveCamera(20, 1, 0.05, 50);
  scene.environment = environment;
  scene.environmentIntensity = 0.8;
  scene.add(light, twin.group);
  twin.setFit(size);
  twin.setLook(look);
  twin.motion.play(null);
  twin.motion.calmSway();
  twin.setDisc(0); // 바닥 그림자는 그리지 않는다
  const page = document.createElement("canvas"), ink = page.getContext("2d");
  page.width = page.height = PX;

  /** 꼬리를 흔들다 말고 눈을 뜬 채 서 있을 때까지 시간을 돌린다. 몸짓으로 알아보는 손질은 그 몸짓을 하는 때까지 더 돌린다 */
  function stand({ act, snap } = {}) {
    const { motion } = twin;
    for (let i = 0; i < 30 || ((motion.acting || motion.lids > 0) && i < 200); i++) motion.update(1 / 30);
    if (snap) motion.play(act);
    for (let t = 0; t < (snap ?? 0); t += 1 / 30) motion.update(1 / 30);
  }
  /** 머리나 온몸이 그림에 꼭 차게 카메라를 놓는다. 가까운 쪽이 크게 보이므로 놓고 다시 재기를 되풀이한다 */
  function aim(view) {
    const { turn: [yaw, pitch], least } = VIEWS[view], { tips, head } = twin.salon.outline(), axes = [0, 1, 2].map(() => new THREE.Vector3()), target = new THREE.Vector3(), seen = new THREE.Vector3(), slope = Math.tan(rad(camera.fov / 2));
    const spots = tips.filter(([, , onHead]) => isWhole(view) || onHead).map(([bone, tip]) => new THREE.Vector3(...tip).applyMatrix4(twin.motion.b[bone].matrixWorld)), from = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - rad(pitch), rad(yaw));
    for (const spot of spots) target.addScaledVector(spot, 1 / spots.length);
    let half = head * 6;
    for (let i = 0; i < 4; i++) {
      camera.position.copy(target).addScaledVector(from, half / slope);
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      camera.matrixWorld.extractBasis(...axes);
      const box = [1, 1, -1, -1].map((v) => v * Infinity);
      for (const spot of spots) {
        seen.copy(spot).applyMatrix4(camera.matrixWorldInverse).multiplyScalar(-1 / spot.clone().applyMatrix4(camera.matrixWorldInverse).z);
        box[0] = Math.min(box[0], seen.x); box[1] = Math.min(box[1], seen.y); box[2] = Math.max(box[2], seen.x); box[3] = Math.max(box[3], seen.y);
      }
      const away = half / slope;
      target.addScaledVector(axes[0], ((box[0] + box[2]) / 2) * away).addScaledVector(axes[1], ((box[1] + box[3]) / 2) * away);
      half = Math.max((Math.max(box[2] - box[0], box[3] - box[1]) / 2) * away * MARGIN, head * least);
    }
    camera.position.copy(target).addScaledVector(from, half / slope);
    camera.far = isWhole(view) ? 50 : half / slope + head * BEHIND;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  /** 옮겨 담은 그림의 주소. 압축은 화면을 멈추지 않고 한다 */
  const inked = () => new Promise((done) => { page.toBlob((blob) => done(URL.createObjectURL(blob)), "image/webp", 0.9); });

  return {
    /** @returns { picture 그림의 주소, short 털이 짧아 모양이 덜 나온 정도 }. id가 null이면 원래 모습. 그만두면 null */
    async take(id) {
      const cut = id ? CUTS[id] : undefined, done = await twin.salon.groom(cut ?? null, false);
      if (signal.aborted) return null;
      stand(cut);
      const { domElement } = renderer, ratio = renderer.getPixelRatio(), side = Math.min(PX, domElement.width, domElement.height);
      aim(cut?.view ?? "face");
      // 무대의 화면 한쪽에 그려서 옮겨 담고 바로 무대를 다시 그린다. 한 번에 끝나서 화면에는 보이지 않는다
      twin.update(0.001, camera, side);
      renderer.setViewport(0, 0, side / ratio, side / ratio);
      renderer.setScissor(0, 0, side / ratio, side / ratio);
      renderer.setScissorTest(true);
      renderer.clear();
      renderer.render(scene, camera);
      ink.clearRect(0, 0, PX, PX);
      ink.drawImage(domElement, 0, domElement.height - side, side, side, 0, 0, PX, PX);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, domElement.width / ratio, domElement.height / ratio);
      refresh();
      return { picture: await inked(), short: done?.short ?? 0 };
    },
    close() {
      scene.remove(light, twin.group);
      twin.dispose();
    },
  };
}

/**
 * 이 강아지로 찍어 둔 그림들. 같은 그림은 다시 찍지 않는다
 * @param stage openBooth의 stage
 * @param getDog () => openBooth의 dog
 */
export function createAlbum(stage, getDog) {
  let made = new Map(), last = Promise.resolve();

  async function fill(ids, onPicture, signal) {
    const pages = made, missing = ids.filter((id) => !pages.has(id));
    for (const id of ids) if (pages.has(id)) onPicture(id, pages.get(id));
    if (!missing.length || signal.aborted) return;
    const booth = await openBooth(stage, getDog(), signal);
    try {
      for (const id of missing) {
        const page = await booth.take(id);
        if (!page || pages !== made) return; // 그만두었거나, 찍는 동안 강아지의 모습이 바뀌었다
        pages.set(id, page);
        onPicture(id, page);
        await new Promise((next) => { setTimeout(next); }); // 무대의 강아지가 움직일 틈을 준다
      }
    } finally {
      booth.close();
    }
  }
  return {
    /** 앞에 부탁한 것이 끝나면 이어서 찍는다 */
    take(ids, onPicture, signal) {
      last = last.catch(() => {}).then(() => (signal.aborted ? undefined : fill(ids, onPicture, signal)));
      return last;
    },
    /** 치수나 특징이 바뀌어 찍어 둔 그림이 맞지 않는다 */
    forget() {
      for (const { picture } of made.values()) URL.revokeObjectURL(picture);
      made = new Map();
    },
  };
}
