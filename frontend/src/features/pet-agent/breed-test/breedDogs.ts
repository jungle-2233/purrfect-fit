/** 품종을 눌러 볼 때 쓰는 강아지. 파일은 public/breed-test/<id>/에 있다. */
export type BreedDog = {
  id: string;
  name: string;
  coat: string;
  /** 넣어 둔 파일의 털 수. dog-more.bin이 있으면 42만 올, 없으면 7만 올이다. */
  hairs: "42만 올" | "7만 올";
};

/** 콩이가 원래 쓰는 강아지. 3D 파일은 public/dogs/에 있는 것을 그대로 쓴다. */
export const DEFAULT_BREED_ID = "curly-white";

export const BREED_DOGS: BreedDog[] = [
  { id: DEFAULT_BREED_ID, name: "말티푸", coat: "곱슬", hairs: "42만 올" },
  { id: "maltipoo-wavy", name: "말티푸", coat: "긴 웨이브", hairs: "7만 올" },
  { id: "maltese", name: "말티즈", coat: "긴 털", hairs: "42만 올" },
  { id: "maltese-trim", name: "말티즈", coat: "짧은 털", hairs: "7만 올" },
  { id: "pomeranian", name: "포메라니안", coat: "풍성한 털", hairs: "42만 올" },
  { id: "pomeranian-trim", name: "포메라니안", coat: "짧은 미용", hairs: "7만 올" },
  { id: "shih-tzu", name: "시추", coat: "긴 털", hairs: "7만 올" },
  { id: "shih-tzu-trim", name: "시추", coat: "짧은 털", hairs: "7만 올" },
  { id: "chihuahua", name: "치와와", coat: "단모", hairs: "7만 올" },
  { id: "chihuahua-long", name: "치와와", coat: "장모", hairs: "7만 올" },
  { id: "chihuahua-deer", name: "치와와", coat: "사슴 머리 단모", hairs: "7만 올" },
  { id: "chihuahua-deer-long", name: "치와와", coat: "사슴 머리 장모", hairs: "7만 올" },
  { id: "pug", name: "퍼그", coat: "단모", hairs: "7만 올" },
];
