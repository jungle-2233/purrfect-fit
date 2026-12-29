// shortcut: API로는 예시 원료인지 알 수 없어 상품 ID를 임시로 적어 둔다. DB의 원료를 실제 원료로 바꾼 상품은 여기에서 지운다.
const EXAMPLE_INGREDIENT_IDS = new Set([
  "196f2992-c674-406e-88fe-27974e82c5f3", // 와이즈테일
  "a746bfb2-9bdb-4675-af52-ba24578683e7", // 뽀시래기
  "9a2c2ed3-1763-4c66-8560-1b4aca85c5db", // 조공
]);
export const hasExampleIngredients = (productId: string) => EXAMPLE_INGREDIENT_IDS.has(productId);
