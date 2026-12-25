const pages = new Set(["/", "/products", "/pet-agent", "/dog-profile", "/login", "/size-check", "/allergy-check"]);

export function cartReturnPath(from: string | string[] | undefined, products: { productId: string }[]) {
  if (typeof from !== "string") return "/products";
  // 상세의 담기 버튼은 기존 상품 ID를, 헤더는 검색 조건을 포함한 경로를 전달한다.
  if (products.some(item => item.productId === from)) return `/products/${from}`;
  const [path] = from.split(/[?#]/, 1);
  if (pages.has(path) || products.some(item => path === `/products/${item.productId}`)) return from;
  return "/products";
}
