// 무늬를 실제 cm로 붙인다. 옷이 커지면 무늬가 늘어나지 않고 옷감이 더 보인다.
import { clamp } from "./grid.js";

/**
 * @param shape item.json의 shape. shape.fabric에 무늬 그림이 실제로 몇 cm인지 적혀 있다(tools/dog-clothes/src/widen.py)
 * @param size 사이즈표 한 줄
 */
export function makeFabric(shape, size) {
  const { fabric, hemBand = 0, collar = 0 } = shape,
    body = size.backCm * (1 - hemBand), // 목솔기에서 밑단 띠까지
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
    /** 세운 목. part = 목솔기 0 ~ 목 끝 1 */
    collar: (part) => (collar ? fabric.seam * (1 - clamp(part, 0, 0.98)) : 0),
    /** 사진 속 옷의 치수(cm). 사진의 가로는 줄마다 이 옷의 둘레에 맞춰 펴 놓았다 */
    photo: fabric,
  };
}
