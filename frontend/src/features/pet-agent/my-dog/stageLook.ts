import type { DogLook } from "@/entities/pet/dogLook";

/**
 * 사진 색 대신 3D의 원래 색을 쓰는 강아지. 시험 사진의 색을 넣어 보니 무늬가 뭉개지거나
 * (퍼그의 검은 귀, 시추 얼룩) 흰 털이 갈색이나 회색으로 나왔다.
 * 흑색 시바견은 시험 사진에서 색을 읽지 못해 넣어 보지 못했고, 황갈색 점이 뭉개질 것 같아 뺐다.
 */
const OWN_COLOR_MODELS = new Set([
  "chihuahua",
  "maltese",
  "maltese-trim",
  "pomeranian",
  "pug",
  "shiba-black",
  "shih-tzu-trim",
]);

const NO_COLORS: DogLook["colors"] = {
  base: null,
  back: null,
  belly: null,
  chest: null,
  legs: null,
  head: null,
  muzzle: null,
  tail: null,
  ears: null,
  white: null,
};

/** 저장된 특징 가운데 그 3D에 넣어도 되는 것만 남긴다. */
export function toStageLook(baseModel: string, look: DogLook): DogLook {
  return OWN_COLOR_MODELS.has(baseModel) ? { ...look, colors: NO_COLORS } : look;
}
