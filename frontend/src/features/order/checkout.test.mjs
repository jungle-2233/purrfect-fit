import assert from "node:assert/strict";
import test from "node:test";
import { recentAddresses, validateCheckout } from "./checkout.ts";

function checkout(overrides = {}) {
  const form = new FormData();
  const fields = {
    recipient: " 김콩이 ", phone: "010-1234-5678", postalCode: "01234",
    address: "서울시 예시로 10", payment: "간편결제", request: " 문 앞 ",
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return validateCheckout(form);
}

test("배송지의 앞자리 0은 유지하고 연락처와 요청사항을 정리한다", () => {
  assert.deepEqual(checkout(), {
    delivery: { recipient: "김콩이", phone: "01012345678", postalCode: "01234", address: "서울시 예시로 10", detail: "" },
    request: "문 앞", payment: "간편결제",
  });
});

test("잘못된 주문 정보는 수정할 필드를 알려 준다", () => {
  for (const [field, value] of Object.entries({
    recipient: "  ", phone: "010-123-4567", postalCode: "1234a", address: "예시로", payment: "",
  })) assert.equal(checkout({ [field]: value }).field, field);
});

test("구형 주문과 중복 주소는 제외하고 상세 주소가 다르면 따로 표시한다", () => {
  const first = checkout();
  const second = checkout({ detail: "202호" });
  assert.deepEqual(recentAddresses([{ checkout: second }, {}, { checkout: first }, { checkout: checkout({ request: "" }) }]),
    [second.delivery, first.delivery]);
});
