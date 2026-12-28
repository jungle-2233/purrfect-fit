import { tagLabels } from "@/entities/product/tags";
import { products, vestId } from "@/entities/product/shopProducts";

export { products, vestId };

export const featured = [vestId, "9c9818a0-7221-4d4d-ae3a-21221d5ce66b", "c536a528-9a17-445b-8cd7-52ad51c749b4", "a0b5c680-d5bd-4dda-aabe-c6992958610e", "196f2992-c674-406e-88fe-27974e82c5f3"];
export const related = ["9c9818a0-7221-4d4d-ae3a-21221d5ce66b", "3267bcac-9b4f-43aa-82ce-c3ee471591be", "a0b5c680-d5bd-4dda-aabe-c6992958610e", "196f2992-c674-406e-88fe-27974e82c5f3"];

export function selectProducts(ids: string[]) {
  return ids.flatMap(id => products.filter(product => product.productId === id));
}

const normalize = (value: string) => value.toLowerCase().replace(/[\s·]/g, "");

export function searchProducts(query: string, category: string) {
  const terms = query.trim().split(/\s+/).map(normalize);
  return products.filter((product) => {
    const { name, brand, category: group } = product;
    const tags = tagLabels(product.tags);
    if ("searchIngredients" in product) tags.push(...product.searchIngredients);
    // 카테고리 범위가 이미 고정됐을 때 상위 카테고리명(예: 산책·외출)이 하위 키워드 검색에 섞이지 않게 한다.
    const fields = category ? [brand, name, ...tags] : [brand, name, group, ...tags];
    const content = normalize(fields.join(" "));
    return (!category || group === category) && terms.every(term => content.includes(term));
  });
}
