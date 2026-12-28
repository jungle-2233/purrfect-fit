import type { Receipt } from "@/entities/order/storage";

export function receiptProducts(items: Receipt["items"]) {
  const seen = new Set<string>();
  return items.filter(({ productId }) => {
    if (seen.has(productId)) return false;
    seen.add(productId);
    return true;
  });
}

// 배송 API 연결 전 테스트 주문은 시안처럼 주문일에서 사흘 뒤에 도착한다고 가정한다.
export function estimatedArrival(createdAt: string) {
  const arrival = new Date(createdAt);
  if (Number.isNaN(arrival.getTime())) return null;
  arrival.setUTCDate(arrival.getUTCDate() + 3);
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short",
  }).formatToParts(arrival);
  const { month, day, weekday } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${month}월 ${day}일(${weekday})`;
}

// 착용 이미지가 있는 옷 중 주문서에 먼저 나온 옷을 보여 준다.
const outfits = new Map([
  ["d489b7d8-5fcf-460a-9486-417548256161", "/order/kong-snowpop.png"],
  ["c9422494-27a5-49c8-b730-18c170ac1c99", "/order/kong-floral.png"],
]);

export function receiptDog(items: Receipt["items"]) {
  for (const item of items) {
    const src = outfits.get(item.productId);
    if (src) return { src, alt: item.name + " 착용 모습 · 콩이" };
  }
  return { src: "/figma-1223/kong-front.png", alt: "콩이" };
}

export function receiptLabel(item: Receipt["items"][number]) {
  const { name, option, quantity } = item;
  const showOption = option && option !== "단일 상품" && name.trimEnd().split(/\s+/).at(-1) !== option;
  const label = showOption ? `${name} ${option}` : name;
  return quantity > 1 ? `${label} · ${quantity}개` : label;
}
