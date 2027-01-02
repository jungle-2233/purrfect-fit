import type { SellerPlace, ServiceType } from "./placeTypes";

/** 메뉴 이름. 업종에 따라 미용 메뉴와 객실 가운데 있는 것만 적는다. */
export function servicesLabel(categories: ServiceType[]): string {
  if (!categories.includes("hotel")) return "메뉴 · 요금";
  return categories.includes("grooming") ? "메뉴 · 객실 · 요금" : "객실 · 요금";
}

/** 지금 업종의 메뉴·객실. 업종을 바꾸면 전 업종의 것이 꺼진 채 남아서 뺀다. */
export function currentServices<T extends { serviceType: ServiceType }>({ categories, services }: { categories: ServiceType[]; services: T[] }): T[] {
  return services.filter(({ serviceType }) => categories.includes(serviceType));
}

/** 홈에 보여 줄 할 일. missing은 서버(find_missing)가 보내는 이름이다. */
export function placeTodos({ categories, missing }: Pick<SellerPlace, "categories" | "missing">) {
  const hours = missing.filter((name) => ["영업시간"].includes(name));
  const services = missing.filter((name) => ["미용 메뉴", "객실"].includes(name));
  // 서버에 새 항목이 생겨도 사라지지 않게 나머지는 모두 가게 정보에 둔다
  const info = missing.filter((name) => !hours.includes(name) && !services.includes(name));
  return [
    { label: "가게 정보", href: "/seller/place", detail: "주소, 연락처, 예약 받는 방식, 사진", missing: info },
    { label: "영업시간 · 휴무", href: "/seller/hours", detail: "요일마다 여는 시간과 쉬는 시간", missing: hours },
    { label: servicesLabel(categories), href: "/seller/services", detail: "체중별 가격과 추가금", missing: services },
  ];
}
