# 주문과 구매 기록 (담당: ljw0320, yeooonee)

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

## ✅ 정해진 것 (2026-12-26 dev)

아래 제안과 다르면 이쪽이 기준입니다.

- DB는 `backend/app/orders/models.py`에 있습니다.
- 배송 상태가 `order_items`에 있습니다: `status`(`new`, `preparing`, `shipping`, `delivered`), `carrier`, `tracking_number`, `confirmed_at`, `shipped_at`, `delivered_at`. 아래 형식에는 없는 칸입니다.
- 구매자는 배송 중(`shipping`)인 상품만 `POST /api/orders/items/{orderItemId}/receive`로 구매확정(상품을 받았다는 확인)을 할 수 있습니다. 확인하면 판매자의 배송 완료 처리와 똑같이 `delivered`가 되고 `delivered_at`이 채워집니다. `new`, `preparing`은 409입니다.
- 판매자는 아직 보내지 않은 상품(`new`, `preparing`)이 있는 주문에 `POST /api/seller/orders/{orderId}/delay`로 발송 지연을 알립니다. `shipDate`(오늘부터 90일 안)와 `reason`(`restock` 입고 지연, `busy` 주문 몰림, `carrier` 택배사 사정)을 보내면 구매자에게 종 알림(`order_delay`)이 갑니다. 주문 표에는 저장하지 않고, 판매자 주문 목록의 `delayedUntil`은 마지막으로 보낸 알림의 날짜입니다. 마지막과 같은 날짜로 다시 보내면 409입니다. 한 주문에 하루(한국 시간) 3번까지 보낼 수 있고, 넘으면 429입니다.

## ✅ 상품 옵션과 테스트 기록

- 장바구니와 즉시 구매는 `productId`와 `optionId`로 식별합니다. 옵션 UUID는 상품 상세에서 받습니다.
- 주문 항목에는 구매 당시 옵션명 `option`과 추가금을 포함한 개당 가격 `unitPrice`를 보존합니다.
- UUID 전환 시 기존 상품 ID 기반 테스트 기록은 이관하지 않습니다.

## ✅ 중복 주문 방지 (#267)

- 주문을 확정할 때 주문 시도별 UUID인 `idempotencyKey`를 사용합니다. 기존 주문과 판매자 예시 주문은 키가 없어도 됩니다. DB는 `orders.idempotency_key`에 저장하고 같은 사용자와 키의 조합을 한 번만 허용합니다.
- 같은 사용자가 같은 키로 다시 요청하면 현재 가격·재고·판매 상태를 확인하기 전에 저장된 주문과 비교합니다. 같은 내용이면 기존 주문 번호를 반환하고, 다른 내용이면 HTTP 409로 거절합니다. 최초 저장이 실패해 롤백됐다면 같은 키로 다시 시도할 수 있습니다.
- 상품과 옵션별 수량 합계, 받는 분·연락처·우편번호·주소·상세 주소, 배송 요청사항, 결제수단을 비교합니다. 상품 순서와 동일 옵션의 행 분할은 결과에 영향을 주지 않습니다.
- 응답을 받지 못하면 동일 키와 내용으로 먼저 결과를 확인합니다. 의도적으로 다시 구매할 때는 같은 상품이라도 새 키를 발급합니다.
- 주문 번호와 요청 키는 서로 다릅니다. 응답 유실과 새로고침 시 `POST /api/orders/attempt`에 `expectedUserId`, `idempotencyKey`를 보내 저장된 영수증 또는 `null`을 받습니다. 생성과 같은 잠금으로 진행 중인 저장을 기다립니다. 탭에 요청 키, 주문 내용의 해시, 장바구니 복구용 상품 정보만 남기고 배송지 원문은 추가 저장하지 않습니다.

## ✅ 주문 시 판매 상태 검증

- 주문 전 확인과 실제 주문 확정에서 판매자 상태가 `sold_out` 또는 `pending_review`인 상품을 차단합니다. 판매자 설정이 없는 활성 상품은 기존 옵션·가격·재고 기준으로 주문을 허용합니다.
- 한 항목이라도 검증에 실패하면 주문 전체를 중단하고 재고를 유지합니다. 기존 HTTP 409의 `detail` 문자열에 공통 구매 불가 문구와 다른 항목의 가격 변경·재고 부족 사유를 함께 보냅니다.
- 주문 확정과 판매자 설정 쓰기는 상품 행을 ID 순서로 먼저 잠급니다. 주문이 잠금을 얻은 뒤 판매 상태를 다시 읽습니다.

## ✅ 테스트 주문 생성과 완료 화면 (#11, 이정욱)

- 로그인 후 장바구니와 즉시 구매 모두 `POST /api/orders`를 호출합니다. 실제 결제는 하지 않습니다. 주문자는 인증 세션으로 결정하며 `expectedUserId`는 화면을 작성한 계정이 맞는지 확인하는 용도입니다. 다르면 409로 중단합니다.
- 요청에는 `expectedUserId`, `idempotencyKey`, `checkout`(아래 주문의 수령인부터 결제수단까지), `items`(각각 `productId`, `optionId`, `quantity`, `expectedUnitPrice`)를 보냅니다. 총액은 서버에서 계산합니다. 판매자 구분 없이 전체 상품 합계 50,000원 미만은 배송비 3,000원, 이상은 무료입니다.
- 성공 시 200과 아래 주문 전체를 반환합니다. 상품별 409는 기존 `detail` 문구와 함께 `issues` 배열에 `productId`, `optionId`, `codes`를 보냅니다. 코드는 `price_changed`, `out_of_stock`, `unavailable`입니다. 가격이 달라지면 다시 확인받습니다.
- 성공한 장바구니 주문만 구매 수량을 뺍니다. 정리 실패는 주문 완료와 별도로 안내합니다. 바로 구매 및 주문 실패 시 장바구니를 유지합니다. 완료 화면의 구매 기록은 `GET /api/orders/me`로 확인합니다.
- 주문서에서만 `GET /api/orders/recent-addresses?expectedUserId=…`로 본인의 중복 없는 최근 배송지 최대 5개를 받습니다. 응답에는 `recipientName`, `phone`, `postalCode`, `address`, `addressDetail`만 포함합니다. 브라우저 테스트 기록은 이관하거나 삭제하지 않습니다.

## ✅ 회원 배송지와 지도 첫 진입 (#569)

- 본인 세션과 쿼리의 `expectedUserId`가 일치해야 합니다. 계정이 바뀌면 409, 다른 회원의 배송지 ID는 404입니다.
- `GET /api/users/me/addresses`는 기본 배송지를 먼저 반환합니다. 주문서의 배송지 5개 필드에 `addressId`, `label`(선택, 최대 30자), `isDefault`가 추가됩니다.
- 같은 경로에 POST로 등록하거나 `/{addressId}`에 PATCH로 배송지 5개 필드와 별칭을 함께 수정합니다. DELETE로 삭제하고, `/{addressId}/default`에 PATCH로 기본 배송지를 바꿉니다.
- 최대 10개, 첫 등록은 기본 배송지입니다. 기본 배송지를 삭제하면 가장 최근 등록한 나머지 주소를 지정합니다. 기존 주문은 자동 이관하거나 수정하지 않습니다.
- 주문서의 최근 배송지와 직접 입력은 유지합니다. 기본 배송지 응답이 늦어도 직접 선택하거나 편집 중인 값은 유지합니다.
- 지도 첫 진입 시 현재 위치를 얻지 못한 로그인 회원만 `GET /api/users/me/addresses/default/location`으로 `{ "address": "기본 주소" }` 또는 `null`을 받습니다. 기본 주소만 카카오에서 좌표로 변환하고 사용할 수 없으면 서울숲역을 유지합니다.

## #23 연동 명세 · 이서연 담당, #11 구현 범위 밖

- ✅ 본인 주문 목록 `GET /api/orders`는 주문 번호별 최신순 10건씩 ‘더 보기’로 이어서 조회합니다. 주문 번호·시각, 상품 목록과 상품별 실제 배송 상태, 상품 합계·배송비·총액을 표시합니다. 수령인·연락처·주소·배송 요청은 목록에서 제외합니다. 응답은 `orders`(아래 "주문 목록의 주문")와 `hasMore`이고, 이어서 받을 때는 `before`에 마지막 `orderId`를 보냅니다.
- ✅ 구매확정 버튼은 주문 · 배송 화면에 둡니다. 후기 모음에는 배송이 끝나 후기를 쓸 수 있는 상품만 보입니다.
- 자주 산 상품은 서버 주문을 기준으로 계산합니다. 후기용 `GET /api/orders/me` 계약은 유지합니다. 별도 주문 상세 화면과 상세 조회 API는 이번 범위에서 제외합니다.

## 형식

| 이름 | 필드 |
| --- | --- |
| 주문 ✅ | `orderId`, `orderCode`(화면에 보여 주는 짧은 번호. `ORD-한국 날짜-orderId 앞 8자리`, 예: `ORD-261228-5A717BE3`. 판매자센터와 같습니다), `createdAt`, `items`, `subtotal`, `shipping`, `total`, `recipientName`, `phone`, `postalCode`, `address`, `addressDetail`, `deliveryRequest`, `paymentMethod` |
| 주문한 상품 하나 ✅ | `orderItemId`, `productId`, `name`, `optionId`, `option`, `quantity`, `unitPrice`, `status`, `imageUrl` |
| 주문 목록의 주문 ✅ | `orderId`, `orderCode`, `createdAt`, `subtotal`, `shipping`, `total`, `items`. `items`는 위 "주문한 상품 하나"에 `reviewId`(후기를 안 썼으면 null)와 `isSoldOut`(산 옵션을 지금 다시 살 수 없으면 true. 주문할 때와 같은 기준으로 품절, 판매 중지, 검수 중을 봅니다)을 더한 것입니다 |
| 구매 기록 하나 ✅ | `orderItemId`, `productId`, `name`(주문할 때의 상품 이름), `option`, `imageUrl`(상품 사진), `purchasedOn`, `status`(배송 상태. `delivered`여야 후기를 쓸 수 있다). `reviewId`: 후기를 안 썼으면 null. `questions`: 후기에서 물을 속성 이름, 예: `["size", "comfort"]`. `GET /api/orders/me`가 최근 것부터 줍니다 |

`orderItemId`는 주문한 상품 하나를 구분하는 번호입니다. DB에서는 `order_items`의 `id`가 이 번호입니다.
