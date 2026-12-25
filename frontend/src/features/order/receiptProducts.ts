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
  const date = arrival.toLocaleDateString("ko-KR", {
    timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short",
  });
  return date.replace(" (", "(");
}

// #19에서 착용 시안이 있는 상품 중 주문서에 먼저 나온 옷을 보여 준다.
const outfits = new Map([
  ["prod-baileypet-snowpop", "/order/kong-snowpop.png"],
  ["prod-moyapet-vest", "/order/kong-floral.png"],
]);

export function receiptDog(items: Receipt["items"]) {
  for (const item of items) {
    const src = outfits.get(item.productId);
    if (src) return { src, alt: item.name + " 착용 모습 · 콩이" };
  }
  return { src: "/figma-1223/kong-front.png", alt: "콩이" };
}

export function receiptLabel(item: Receipt["items"][number]) {
  const { name, option } = item;
  return !option || option === "단일 상품" || name.endsWith(option) ? name : name + " " + option;
}
