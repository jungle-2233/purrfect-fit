/** 고를 수 있는 견종. backend/app/codes/seed.py의 BREED와 똑같이 맞춘다. */
export const BREEDS: { code: string; name: string }[] = [
  { code: "maltipoo", name: "말티푸" },
  { code: "maltese", name: "말티즈" },
  { code: "pomeranian", name: "포메라니안" },
  { code: "shih_tzu", name: "시추" },
  { code: "chihuahua", name: "치와와" },
  { code: "pug", name: "퍼그" },
  { code: "shiba", name: "시바견" },
  { code: "poodle", name: "푸들" },
  { code: "bichon", name: "비숑" },
  { code: "yorkshire_terrier", name: "요크셔테리어" },
  { code: "dachshund", name: "닥스훈트" },
  { code: "welsh_corgi", name: "웰시코기" },
  { code: "french_bulldog", name: "프렌치불독" },
  { code: "golden_retriever", name: "골든 리트리버" },
  { code: "jindo", name: "진돗개" },
  { code: "mix", name: "믹스" },
  { code: "etc", name: "기타" },
];

/** 견종을 모르면 null, 여기에 없는 코드면 코드를 그대로 돌려준다. */
export function breedName(code: string | null): string | null {
  return BREEDS.find((breed) => breed.code === code)?.name ?? code;
}
