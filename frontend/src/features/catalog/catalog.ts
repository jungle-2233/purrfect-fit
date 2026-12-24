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
    const content = normalize([brand, name, group, ...tags].join(" "));
    return (!category || group === category) && terms.every(term => content.includes(term));
  });
}
