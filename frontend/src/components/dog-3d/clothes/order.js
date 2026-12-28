// 어떤 옷을 만들지 읽고, 같은 모양의 옷인지 알아보는 이름을 붙인다.
import { TEMPLATES } from "./dress.js";
import { withKind } from "./kinds.js";

/** 옷 모양과 상관없는 값. 무늬 그림과 안쪽 색만 다른 색상은 같은 옷 모양을 함께 쓴다 */
const NOT_SHAPE = ["productId", "name", "color", "sourceUrl", "points", "status", "textureUrl", "lining"];

/** 옷 모양을 정하는 값만 모은 이름 */
export const nameOf = (item, size) =>
  JSON.stringify([size, Object.entries(item).filter(([key]) => !NOT_SHAPE.includes(key))]);

/** 고른 옷(DogOutfit)의 3D를 만들 수 있으면 { item, size, outfit }, 아니면 null */
export function readOutfit(outfit) {
  const item = withKind(outfit.item),
    size = item.sizes.find((row) => row.sizeLabel === outfit.sizeLabel);
  return size && TEMPLATES[item.templateType] ? { item, size, outfit } : null;
}
