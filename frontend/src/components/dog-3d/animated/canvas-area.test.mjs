// 강아지가 칸 밖으로 나가도 잘리지 않게 그림을 넓히는지, 넓혀도 칸 안의 모습은 그대로인지 본다.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { createCanvasArea } from "./canvas-area.js";

const element = ([left, top, width, height], parent = null) => ({
  clientWidth: width,
  clientHeight: height,
  append() {},
  closest: () => parent,
  getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height }),
});

function makeArea(room = [0, 0, 1000, 700]) {
  const size = [0, 0], canvas = { style: {} }, camera = new THREE.PerspectiveCamera(20, 400 / 300, 0.05, 50);
  camera.position.set(0, 0, 3);
  camera.updateMatrixWorld();
  const area = createCanvasArea({ domElement: canvas, setPixelRatio() {}, setSize: (...next) => size.splice(0, 2, ...next) }, camera);
  area.moveTo(element([300, 100, 400, 300], element(room)), { pixelRatio: 1 });
  area.measure();
  return { area, camera, canvas, size };
}

test("칸 안에 다 들어오면 칸만큼만 그린다", () => {
  const { area, size } = makeArea();
  assert.equal(area.cover([40, 40, 360, 270], 0.1), false);
  assert.deepEqual(size, [400, 300]);
});

test("넘어간 쪽으로 넓히고, 넘어가도 되는 데까지만 넓힌다", () => {
  const { area, canvas, size } = makeArea();
  assert.ok(area.cover([-50, 40, 360, 900], 0.1));
  assert.deepEqual(area.spill, { left: 80, top: 0, right: 0, bottom: 300 });
  assert.deepEqual(size, [480, 600]);
  assert.equal(canvas.style.left, "-80px");
});

test("다시 안으로 들어오면 조금 기다렸다가 좁힌다", () => {
  const { area, size } = makeArea();
  area.cover([-50, 40, 360, 270], 0.1);
  assert.equal(area.cover([40, 40, 360, 270], 1), false);
  assert.ok(area.cover([40, 40, 360, 270], 1.1));
  assert.deepEqual(size, [400, 300]);
});

test("넓혀도 강아지는 화면의 같은 자리에 같은 크기로 보인다", () => {
  const { area, camera } = makeArea(), dog = new THREE.Vector3(0.2, -0.1, 0.1);
  const seen = () => {
    camera.updateProjectionMatrix();
    area.widenLens();
    return area.toBox(dog.clone().project(camera));
  };
  const before = seen();
  area.cover([-150, -30, 700, 420], 0.1);
  seen().forEach((px, i) => assert.ok(Math.abs(px - before[i]) < 1e-6));
});
