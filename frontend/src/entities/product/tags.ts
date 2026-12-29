// PRODUCT_TAG 전용 표시명. 원료 코드와 구분한다.
export const productTagNames = new Map([
  ["no_leg_insertion", "다리 끼움 없음"],
  ["back_zipper", "등판 지퍼"],
  ["velcro", "벨크로"],
  ["pullover", "머리 통과형"],
  ["harness_compatible", "하네스 호환"],
  ["waterproof", "방수"],
  ["windproof", "방풍"],
  ["lightweight", "가벼움"],
  ["rustling", "바스락거림"],
  ["cold_protection", "방한"],
  ["thickness_thin", "얇음"],
  ["thickness_thick", "두꺼움"],
  ["all_in_one", "올인원"],
  ["leg_insertion", "다리 끼움"],
  ["soft_texture", "부드러운 식감"],
  ["small_pack", "소포장"],
  ["freeze_dried", "동결건조"],
  ["winter", "겨울"],
  ["snowy_road", "눈길"],
  ["walking", "산책"],
  ["travel", "여행"],
  ["transport", "이동"],
  ["padded_jacket", "패딩"],
  ["winter_wear", "방한복"],
  ["harness", "하네스"],
  ["neck_warmer", "넥워머"],
  ["clothes", "의류"],
  ["snack", "간식"],
  ["food", "사료"],
  ["chicken", "치킨"],
  ["stick", "스틱"],
  ["cube", "큐브"],
  ["treat", "트릿"],
  ["breathable_mesh", "통기성 메쉬"],
  ["grain_free", "그레인프리"],
  ["high_protein", "고단백"],
  ["training_treat", "훈련용 간식"],
  ["reflective", "빛 반사"],
  ["foldable", "접이식"],
  ["non_slip", "미끄럼 방지"],
  ["cooling", "냉감"],
  ["nosework", "노즈워크"],
  ["squeaky", "삑삑이"],
  ["catnip", "캣닢"],
  ["auto_feeder", "자동급식"],
  ["deodorizing", "탈취"],
  ["unscented", "무향"],
  ["dental_care", "구강 관리"],
  ["wet_food", "습식"],
  ["single_ingredient", "단일 원료"],
  ["probiotic", "유산균"],
  ["omega3", "오메가3"],
  ["glucosamine", "글루코사민"],
  ["lutein", "루테인"],
]);

export function tagLabels(tags: readonly string[]) {
  return tags.flatMap((tag) => productTagNames.get(tag) ?? []);
}

const codesByName = new Map(Array.from(productTagNames, ([code, name]) => [name, code]));

export function normalizeTagName(value: string) {
  switch (value) {
    case "다리 끼우는 옷": return "다리 끼움";
    case "부드러운 간식": return "부드러운 식감";
    case "바스락거리는 소리": return "바스락거림";
    default: return value;
  }
}

export function matchesTag(product: { category: string; tags: readonly string[] }, value: string) {
  const { tags, category } = product;
  const name = normalizeTagName(value);
  switch (name) {
    case "가벼운 옷": return category === "clothes" && tags.includes("lightweight");
    case "다리 끼움": return tags.includes("leg_insertion") || tags.includes("all_in_one");
    default: {
      const code = codesByName.get(name);
      return code !== undefined && tags.includes(code);
    }
  }
}
