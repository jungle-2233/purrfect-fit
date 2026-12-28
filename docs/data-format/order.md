# 주문과 구매 기록 (담당: ljw0320, yeooonee)

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

## ✅ 정해진 것 (2026-12-26 dev)

아래 제안과 다르면 이쪽이 기준입니다.

- DB는 `backend/app/orders/models.py`에 있습니다.
- 배송 상태가 `order_items`에 있습니다: `status`(`new`, `preparing`, `shipping`, `delivered`), `carrier`, `tracking_number`, `confirmed_at`, `shipped_at`, `delivered_at`. 아래 형식에는 없는 칸입니다.

## ✅ 상품 옵션과 테스트 기록

- 장바구니와 즉시 구매는 `productId`와 `optionId`로 식별합니다. 옵션 UUID는 상품 상세에서 받습니다.
- 주문 항목에는 구매 당시 옵션명 `option`과 추가금을 포함한 개당 가격 `unitPrice`를 보존합니다.
- UUID 전환 시 기존 상품 ID 기반 테스트 기록은 이관하지 않습니다.

## 형식

| 이름 | 필드 |
| --- | --- |
| 주문 | `orderId`, `createdAt`, `items`, `subtotal`, `shipping`, `total`, `recipientName`, `phone`, `postalCode`, `address`, `addressDetail`, `deliveryRequest`, `paymentMethod` |
| 주문한 상품 하나 | `orderItemId`, `productId`, `name`, `optionId`, `option`, `quantity`, `unitPrice` |
| 구매 기록 하나 ✅ | `orderItemId`, `productId`, `name`(주문할 때의 상품 이름), `option`, `purchasedOn`. `reviewId`: 후기를 안 썼으면 null. `questions`: 후기에서 물을 속성 이름, 예: `["size", "comfort"]`. `GET /api/orders/me`가 최근 것부터 줍니다 |

`orderItemId`는 주문한 상품 하나를 구분하는 번호입니다. DB에서는 `order_items`의 `id`가 이 번호입니다. 지금 프론트 코드에는 아직 없어서 추가해야 합니다.
