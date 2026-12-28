// 끼거나 남는 부위의 옷을 칠하고, 몸을 재는 선(animated/fit.js의 RINGS)이 놓인 자리를 알려 준다. 판정은 하지 않는다.
import * as THREE from "three";
import { fitPos, RINGS } from "../animated/fit.js";

const PARTS = ["neck", "chest", "back"];
const WIDTH = { neck: 0.032, chest: 0.055, back: 0.085 }; // 칠하는 폭의 반(m)
const REAR = 4; // 등은 전체가 아니라 밑단 쪽만 칠한다. RINGS.back에서 칠할 자리의 번호
const STRENGTH = 0.9;

/** 고리 모양으로 놓인 점들이 이루는 면 { y, z 앞뒤 방향, at 가운데 }. 좌우가 같은 고리라 x는 보지 않는다 */
function planeOf(ring) {
  const ys = ring.map((p) => p[1]),
    top = ring[ys.indexOf(Math.max(...ys))],
    bottom = ring[ys.indexOf(Math.min(...ys))],
    [dy, dz] = [top[1] - bottom[1], top[2] - bottom[2]],
    long = Math.hypot(dy, dz),
    [y, z] = [-dz / long, dy / long];
  return { y, z, at: y * ((top[1] + bottom[1]) / 2) + z * ((top[2] + bottom[2]) / 2) };
}

/** @param U 강아지와 함께 쓰는 셰이더 값(cloth-shader.js의 uMark, uSpot) */
export function createFitMap(U) {
  let rings = RINGS;
  return {
    /** 강아지 치수가 바뀌었을 때 */
    setFit(fit) {
      rings = Object.fromEntries(PARTS.map((part) => [part, RINGS[part].map((p) => fitPos(fit, p))]));
      PARTS.forEach((part, i) => {
        const { y, z, at } = part === "back" ? { y: 0, z: 1, at: rings.back[REAR][2] } : planeOf(rings[part]);
        U.uSpot.value[i].set(y, z, at, WIDTH[part] * fit.scale);
      });
    },
    /** @param marks [{ part, paint 칠할 색. null이면 칠하지 않는다 }]. 여기에 없는 부위는 원래 색으로 돌아간다 */
    paint(marks) {
      PARTS.forEach((part, i) => {
        const { paint } = marks.find((mark) => mark.part === part) ?? {},
          { r, g, b } = new THREE.Color(paint ?? "#000");
        U.uMark.value[i].set(r, g, b, paint ? STRENGTH : 0);
      });
    },
    /** 부위마다 몸을 재는 선. 목과 가슴은 side(1 또는 -1) 쪽 절반을 위에서 아래로, 등은 꼬리에서 목으로 */
    lines(side) {
      const half = (ring) => ring.filter(([x]) => x * side >= 0).sort((a, b) => b[1] - a[1]);
      return { neck: half(rings.neck), chest: half(rings.chest), back: rings.back };
    },
  };
}
