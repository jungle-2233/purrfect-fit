import { products, vestId } from "@/entities/product/shopProducts";

export { products, vestId };

export const featured = [vestId, "prod-padding-b", "prod-petbeo-harness", "prod-thereal-salmon", "prod-wisetail-food"];
export const related = ["prod-padding-b", "prod-snow-shoes", "prod-thereal-salmon", "prod-wisetail-food"];

export function selectProducts(ids: string[]) {
  return ids.flatMap(id => products.filter(product => product.productId === id));
}

const normalize = (value: string) => value.toLowerCase().replace(/[\s·]/g, "");

export function searchProducts(query: string, category: string) {
  const terms = query.trim().split(/\s+/).map(normalize);
  return products.filter(({name, brand, category: group, tags}) => {
    // 카테고리 범위가 이미 고정됐을 때 상위 카테고리명(예: 산책·외출)이 하위 키워드 검색에 섞이지 않게 한다.
    const fields = category ? [brand, name, ...tags] : [brand, name, group, ...tags];
    const content = normalize(fields.join(" "));
    return (!category || group === category) && terms.every(term => content.includes(term));
  });
}
