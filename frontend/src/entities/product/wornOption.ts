// 판매 옵션이 착용 색상과 사이즈의 조합인 상품만 연결한다.
// 다른 상품의 자동 생성된 3D 색상은 판매 옵션이 아닐 수 있다.
const colors = new Map<string, string[]>([
  ["e1ed3c45-7dd7-4b17-a1a1-2be2ce9adfce", ["베이지", "옐로우", "핑크", "차콜"]],
  ["39644be5-8709-4bcc-a28e-57fd3902bf53", ["베이지", "브라운", "핑크", "네이비"]],
  ["5047062e-0e8e-476c-be72-ea29012289c4", ["카키", "오렌지", "옐로우", "아이보리", "그레이"]],
  ["88bc61b8-3e71-4d13-8ca3-655694bb7607", ["블루", "핑크"]],
]);

export function saleColors(productId: string) {
  return colors.get(productId) ?? [];
}

export function hasSaleColors(productId: string) {
  return colors.has(productId);
}

export function wornOption(productId: string, color: string | null, size: string) {
  if (!hasSaleColors(productId)) return size;
  return color && saleColors(productId).includes(color) ? `${color} ${size}` : "";
}
