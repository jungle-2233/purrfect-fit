// 원료 코드의 이름. backend/app/codes/seed.py의 INGREDIENT와 같다. 코드가 늘면 함께 더한다.
const NAMES: Record<string, string> = {
  chicken: "닭", beef: "소", salmon: "연어", duck: "오리", milk: "우유", sweet_potato: "고구마",
  wheat: "밀", turkey: "칠면조", pork: "돼지", lamb: "양", tuna: "참치", egg: "계란",
  corn: "옥수수", rice: "쌀", soy: "대두", potato: "감자", pea: "완두콩", carrot: "당근",
  pumpkin: "단호박", tapioca: "타피오카", rosemary: "로즈마리", vegetable_glycerin: "식물성 글리세린",
};

type Ingredient = { rawName: string; ingredientCode: string | null };
export type ReadIngredient = { rawName: string; readAs: string | null };

/**
 * 상품에 적힌 원료마다 우리가 읽은 이름. "육류(닭, 소)"처럼 여러 줄로 온 원료는 하나로 모은다.
 * 못 읽은 부분이 있으면 readAs는 null이다. API는 순서를 지키지 않으므로 상품에 적힌 순서로 놓는다.
 */
export function readIngredients(ingredients: Ingredient[], rawIngredients: string | null): ReadIngredient[] {
  const raw = rawIngredients ?? "";
  return [...new Set(ingredients.map(({ rawName }) => rawName))]
    .sort((a, b) => raw.indexOf(a) - raw.indexOf(b))
    .map((rawName) => {
      const codes = ingredients.filter((row) => row.rawName === rawName).map((row) => row.ingredientCode);
      const names = codes.flatMap((code) => (code === null ? [] : [NAMES[code] ?? code]));
      return { rawName, readAs: codes.includes(null) ? null : names.join(", ") };
    });
}
