import type { Checkout, Receipt } from "@/entities/order/storage";

export const payments = ["신용·체크카드", "간편결제", "계좌이체"];

export const sampleDelivery = {
  recipient: "김콩이",
  phone: "01000000000",
  postalCode: "01234",
  address: "서울시 예시로 10",
  detail: "101동 202호",
};

export function validateCheckout(data: FormData): Checkout | { field: string; message: string } {
  const read = (key: string) => String(data.get(key) ?? "").trim();
  const recipient = read("recipient");
  const phone = read("phone");
  const postalCode = read("postalCode");
  const address = read("address");
  const payment = read("payment");
  if (!/\p{L}/u.test(recipient)) {
    return { field: "recipient", message: "받는 분의 이름을 입력해 주세요." };
  }
  if (!/^01[016789][ -]?\d{3,4}[ -]?\d{4}$/.test(phone) ||
      (phone.startsWith("010") && phone.replace(/\D/g, "").length !== 11)) {
    return { field: "phone", message: "휴대폰 번호를 확인해 주세요. 예) 010-1234-5678" };
  }
  if (!/^\d{5}$/.test(postalCode)) {
    return { field: "postalCode", message: "우편번호 5자리를 입력해 주세요." };
  }
  if (!/\p{L}/u.test(address) || !/\d/.test(address)) {
    return { field: "address", message: "도로명과 건물번호 또는 지번을 입력해 주세요." };
  }
  if (!payments.includes(payment)) {
    return { field: "payment", message: "결제 수단을 선택해 주세요." };
  }
  return {
    delivery: { recipient, phone: phone.replace(/\D/g, ""), postalCode, address, detail: read("detail") },
    request: read("request"),
    payment,
  };
}

export function recentAddresses(orders: Receipt[]) {
  const seen = new Set<string>();
  return orders.flatMap(({ checkout }) => {
    if (!checkout) return [];
    const key = JSON.stringify(checkout.delivery);
    if (seen.has(key)) return [];
    seen.add(key);
    return [checkout.delivery];
  }).slice(0, 5);
}
