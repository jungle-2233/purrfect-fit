/** 사진에서 고른 3D 묶음. tools/dog-model의 pick.py가 답하는 값과 같다. */
export type DogKind =
  | "maltipoo"
  | "maltese"
  | "pomeranian"
  | "shih-tzu"
  | "chihuahua"
  | "pug"
  | "shiba"
  | "shiba-black";

export type CoatLength = "short" | "medium" | "long";

export const COAT_LENGTHS: { length: CoatLength; label: string }[] = [
  { length: "short", label: "짧음" },
  { length: "medium", label: "중간" },
  { length: "long", label: "긺" },
];

/** 3D 이름과, 그 3D의 털 길이를 몇 배로 할지 */
export type CoatModel = { baseModel: string; furLength: number };

const pair = (short: string, long: string): Record<CoatLength, CoatModel> => ({
  short: { baseModel: short, furLength: 1 },
  medium: { baseModel: long, furLength: 0.65 },
  long: { baseModel: long, furLength: 1 },
});
// 털 길이를 나눠 만든 3D가 없어서 같은 3D의 털만 늘인다
const single = (model: string): Record<CoatLength, CoatModel> => ({
  short: { baseModel: model, furLength: 1 },
  medium: { baseModel: model, furLength: 1.15 },
  long: { baseModel: model, furLength: 1.3 },
});

/** 묶음과 털 길이로 3D를 고르는 표. 여기에만 둔다. 배율은 화면에서 눈으로 보고 정했다. */
export const COAT_MODELS: Record<DogKind, Record<CoatLength, CoatModel>> = {
  maltipoo: pair("curly-white", "maltipoo-wavy"),
  maltese: pair("maltese-trim", "maltese"),
  pomeranian: pair("pomeranian-trim", "pomeranian"),
  "shih-tzu": pair("shih-tzu-trim", "shih-tzu"),
  chihuahua: pair("chihuahua", "chihuahua-long"),
  pug: single("pug"),
  shiba: single("shiba"),
  "shiba-black": single("shiba-black"),
};

export function isDogKind(value: unknown): value is DogKind {
  return typeof value === "string" && Object.hasOwn(COAT_MODELS, value);
}

export function isCoatLength(value: unknown): value is CoatLength {
  return COAT_LENGTHS.some(({ length }) => length === value);
}

/** 3D 파일이 있는 폴더 주소 */
export function modelUrlOf(baseModel: string): string {
  return baseModel === "curly-white" ? "/dogs/curly-white/" : `/breed-test/${baseModel}/`;
}
