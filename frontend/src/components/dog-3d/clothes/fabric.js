// 무늬를 실제 cm로 붙인다. 옷이 커지면 무늬가 늘어나지 않고 옷감이 더 보인다.
import { clamp } from "./grid.js";

const PLAIN = 0.25; // 그림의 양 끝에서 이만큼은 글자와 큰 그림이 없는 옷감이다(tools/dog-clothes/src/widen.py의 SIDE)

/** 0 → w → 0으로 오가는 값. 옷감을 접어 대듯이 이어 붙인다 */
const bounce = (x, w) => w - Math.abs((((x % (2 * w)) + 2 * w) % (2 * w)) - w);

/**
 * @param shape item.json의 shape. shape.fabric에 무늬 그림이 실제로 몇 cm인지 적혀 있다(tools/dog-clothes/src/widen.py)
 * @param size 사이즈표 한 줄
 */
export function makeFabric(shape, size) {
  const { fabric, hemBand = 0 } = shape,
    body = (size.backCm ?? 100) * (1 - hemBand), // 목솔기에서 밑단 띠까지
    // 작은 옷에 등의 큰 그림이 다 들어가지 않으면 그때만 줄인다
    scale = Math.min(1, body / fabric.motifCm);
  return {
    scale,
    /** 배 가운데 0·1, 등 가운데 0.5. side = ±1, share = 등 가운데 0 ~ 배 가운데 1, wide = 이 자리의 옷 둘레(cm) */
    u: (side, share, wide) => clamp(0.5 + (side * share * wide) / 2 / scale / fabric.aroundCm, 0, 1),
    /** 목솔기에서 아래로 잰 길이(cm) */
    v: (down) => fabric.seam + (fabric.end - fabric.seam) * clamp(down / scale / fabric.bodyCm, 0, 1),
    /** 밑단 띠. part = 띠의 시작 0 ~ 끝 1. 사진의 맨 아래는 안감과 배경이 비쳐서 조금 남기고 읽는다 */
    band: (part) => fabric.end + (1 - fabric.end) * 0.8 * clamp(part, 0, 1),
    hasBand: fabric.end < 1,
    /** 등 가운데에서 옆으로 xCm, 목솔기에서 아래로 yCm인 자리의 [u, v]. 주머니처럼 몸판의 무늬가 이어지는 부품에 쓴다 */
    on(xCm, yCm) {
      return [this.u(Math.sign(xCm), 1, Math.abs(xCm) * 2), 1 - this.v(yCm)];
    },
    /** 글자나 큰 그림이 없는 옷감에서 잘라 낸 조각의 [u, v]. 모자나 치맛단처럼 따로 재단한 부품에 쓴다 */
    piece(xCm, yCm) {
      const across = bounce(xCm / fabric.aroundCm, PLAIN),
        down = bounce(yCm, fabric.bodyCm * 0.9);
      return [
        0.02 + across * 0.92,
        1 - (fabric.seam + (fabric.end - fabric.seam) * (0.05 + (down / fabric.bodyCm) * 0.95)),
      ];
    },
    /** 목과 밑단 띠에 쓰는 옷감(시보리, 양털 테두리)에서 잘라 낸 조각의 [u, v]. 그런 옷감이 없으면 몸판의 옷감 */
    trim(xCm, yCm) {
      if (fabric.seam < 0.03) return this.piece(xCm, yCm);
      const tall = (fabric.bodyCm * fabric.seam) / (fabric.end - fabric.seam);
      return [
        0.02 + bounce(xCm / fabric.aroundCm, PLAIN) * 0.92,
        1 - (0.04 + 0.86 * (bounce(yCm, tall) / tall)) * fabric.seam,
      ];
    },
    /** 세운 목. part = 목솔기 0 ~ 목 끝 1 */
    collar: (part) => fabric.seam * (1 - clamp(part, 0, 0.98)),
    /** 무늬 그림의 가로 전체와 세로 전체가 몇 cm인지 */
    cm: [fabric.aroundCm * scale, (fabric.bodyCm * scale) / (fabric.end - fabric.seam)],
    /** 사진 속 옷의 치수(cm). 사진의 가로는 줄마다 이 옷의 둘레에 맞춰 펴 놓았다 */
    photo: fabric,
  };
}
