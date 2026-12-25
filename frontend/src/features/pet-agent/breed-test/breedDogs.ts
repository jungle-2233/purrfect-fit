/** 품종을 눌러 볼 때 쓰는 강아지. 파일은 public/breed-test/<id>/에 있다. */
export type BreedDog = {
  id: string;
  name: string;
  coat: string;
  /** 어떤 크기로 나오는지. 품종의 보통 크기는 강아지 파일(dog.bin)에 들어 있다. */
  size: string;
};

/** 콩이가 원래 쓰는 강아지. 3D 파일은 public/dogs/에 있는 것을 그대로 쓴다. */
export const DEFAULT_BREED_ID = "curly-white";

export const BREED_DOGS: BreedDog[] = [
  { id: DEFAULT_BREED_ID, name: "말티푸", coat: "곱슬", size: "내 강아지 치수" },
  { id: "maltipoo-wavy", name: "말티푸", coat: "긴 웨이브", size: "어깨높이 28cm" },
  { id: "maltese", name: "말티즈", coat: "긴 털", size: "어깨높이 23cm" },
  { id: "maltese-trim", name: "말티즈", coat: "짧은 털", size: "어깨높이 23cm" },
  { id: "pomeranian", name: "포메라니안", coat: "풍성한 털", size: "어깨높이 21cm" },
  { id: "pomeranian-trim", name: "포메라니안", coat: "짧은 미용", size: "어깨높이 21cm" },
  { id: "shih-tzu", name: "시추", coat: "긴 털", size: "어깨높이 27cm" },
  { id: "shih-tzu-trim", name: "시추", coat: "짧은 털", size: "어깨높이 27cm" },
  { id: "chihuahua", name: "치와와", coat: "단모", size: "어깨높이 20cm" },
  { id: "chihuahua-long", name: "치와와", coat: "장모", size: "어깨높이 20cm" },
  { id: "pug", name: "퍼그", coat: "단모", size: "어깨높이 30cm" },
  { id: "shiba", name: "시바견", coat: "황색", size: "어깨높이 38cm" },
  { id: "shiba-black", name: "시바견", coat: "흑색", size: "어깨높이 38cm" },
];
