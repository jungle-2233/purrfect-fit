# 추천 데이터 지도

2026-12-27 · [추천 계획](recommendation-plan.md)의 후보 탐색(B) 조사. **저장할 곳이 있음, 값이 채워져 있음, 추천 코드가 읽음, 사용자 화면에서 사용함**을 각각 확인했다. 조사 당시 워크트리와 로컬 개발 DB 기준이며, 팀 정책을 추가로 확정하지 않는다.

**설계 전제:** 상품군에 필요한 태그·판매자 정보·치수·원료·후기 데이터가 채워져 있다고 가정한다. 아래 로컬 집계는 현재 시드의 상태를 보여주는 검증 참고 자료다. 이 집계로 추천 정책이나 사용할 정보의 범위를 정하지 않는다.

## 1. 추천에서는 어떤 질문에 어떤 정보를 쓰나

| 질문 | 정보와 출처 | 쓰임과 한계 |
| --- | --- | --- |
| 누구에게, 무엇을 찾나? | 선택한 `petId`, 이번 발화, `pets.preferences` | 이번 요청의 목적·필수 조건·선호와 평소 취향을 구분한다. “산책 옷”의 **옷**은 상품 종류, **산책**은 사용 맥락이다. |
| 어떤 상품을 살펴볼까? | `products.category`, `name`, `brand`, `tags`; `seller_product_configs.category_detail`, `search_keywords`, `notice_info`; `products.description`, `raw_materials` | 카테고리는 종류를 좁힌다. 상품명·브랜드·판매자 검색어는 후보를 찾는 단서다. 태그는 정해진 어휘로 기록한 특징·용도이고, 상세 설명·고시·재질 원문은 출처를 보여주거나 질의를 확장할 때 쓸 수 있다. 검색어 매칭이나 원문의 단어 등장만으로 조건 충족을 확정할 수 없다. |
| 반려견에게 맞나? | `pets.neck_cm`·`chest_cm`·`back_cm` ↔ `product_sizes`의 부위별 치수·범위, `products.size_measure_type`·`is_stretchy` | 공식 사이즈 판정 `judge_product()`의 입력이다. `body`(권장 몸 치수)나 판정에 필요한 치수 누락은 현행 옷 실측 규칙으로 확인할 수 없다. `sleeve_cm`·`width_cm`은 옷 입혀 보기용이다. |
| 피해야 할 원료가 있나? | `pets.allergy_status`, `pet_allergies.ingredient_code` ↔ `product_ingredients.ingredient_code`, `ingredient_aliases`, `products.raw_ingredients` | 사료·간식 등에서 코드 일치로 충돌을 확인하고 원료 표기나 매핑이 부족하면 미확인 사유로 쓴다. `products.tags`의 `chicken`이나 `high_protein`은 원료표를 대신할 수 없다. 원료군과 상품 특징은 별개다. |
| 맞는 옵션을 지금 살 수 있나? | `products.is_active`, `seller_product_configs.sale_status`; `product_options.size_id`, `is_active`, `stock`, `extra_price`; `products.price`, `seller_product_configs.shipping_policy` | 판매 노출과 특정 사이즈의 주문 가능 여부를 나눠 확인한다. 상품에 재고가 있어도 맞는 옵션이 있다는 뜻은 아니다. 옵션 가격은 기본가와 추가금으로 구할 수 있지만, 배송비 포함 예산 판단은 별도 정책이 필요하다. |
| 통과한 상품 중 무엇을 먼저 보여줄까? | 확인된 상황·특징과 `pets.preferences`; `reviews`의 `breed`, `weight_kg`, `chest_cm`, `size_label`, `answers`, `rating`, `aspects`; `review_summaries` | 요청에 더 맞는 후보를 앞에 두고, 실착·급여 경험은 표본과 출처가 있는 보조 근거로 쓸 수 있다. 높은 별점이나 비슷한 체중은 치수·알레르기 판정을 바꾸지 않는다. |
| 무엇을 샀고, 써 본 결과는 어땠나? | `orders.user_id` → `order_items.product_id`·`option_id`; `reviews.order_item_id`·`pet_id` | 주문으로 계정의 구매 이력까지 알 수 있다. `order_items`에는 `pet_id`가 없어서 특정 아이가 사용했다고 단정할 수 없다. 후기에서 구매 항목과 반려견이 함께 연결된 경우만 해당 아이의 사용 경험으로 볼 수 있다. 브라우저 찜은 아직 서버 추천 입력이 아니다. |
| 비어 있는 정보를 어떻게 보강하나? | `seller_inquiries.resolved_value`·`ingredient_confirm_status`, `seller_spec_cells`, `seller_ai_inspections` | 판매자 답변·검수로 치수나 원료의 공백을 줄일 수 있다. AI 추출값, 검수 대기값과 구매자 판정에 쓰는 공개 스펙은 구분한다. 현재 코어는 이 표들을 직접 읽지 않는다. |

`products.category = clothes`와 `PRODUCT_TAG / walking`은 함께 성립할 수 있다. 반대로 `products.category = outdoor`는 상품 종류가 산책 용품이라는 뜻이며, ‘산책 옷’의 의류 조건을 대신하지 않는다. `walking`은 사용 맥락, `waterproof`는 확인할 기능, `no_leg_insertion`은 입히는 방식이다. 어느 특징을 필수로 볼지는 요청에서 정하고, 태그가 빠졌으면 그 특징이 없다고 단정하지 않는다.

`pet_images`와 `pet_models.look`은 사진·3D 외형을 제공한다. 치수 판정에는 별도로 저장된 `pets`의 실측을 쓴다. 주문의 연락처·배송지는 상품의 적합성이나 취향을 판단할 정보가 아니다.

## 2. 카테고리별로 답할 수 있는 범위

모든 카테고리에 상품명·브랜드·가격·옵션·재고·태그·설명이라는 공통 표면이 있다. 아래는 추가로 사용할 만한 데이터와 현재 구조화해서 답하기 어려운 질문의 예다.

| 기준 카테고리 | 활용할 수 있는 정보 | 그대로는 답하기 어려운 질문 |
| --- | --- | --- |
| 의류·패션 `clothes` | 치수·신축성, 방한·방풍·방수·착용 방식 태그, 실착 후기 | 다리를 어디까지 덮는지, 배변 컷 형태나 복부 여유 |
| 산책·외출 `outdoor` | 상품 종류·기능 태그, 데이터가 있는 착용 상품의 사이즈표 | 이동장·가방의 내경·허용 하중, 줄 길이; `body` 표기의 공식 판정 |
| 사료 `food`, 간식 `snack` | 등록 원료·알레르기, 식감·훈련용 태그, 기호성·급여 후 반응 후기 | 칼로리·입자 크기·정규화된 중량과 단가, 연령·질환 적합성 |
| 영양제·건강 `health` | 등록 원료, 상품 설명·고시, 급여 경험 후기 | 유효 성분 함량·급여량·치료 효과. 상품 문구만으로 효능을 판정할 수 없음 |
| 위생·배변·목욕 `hygiene` | 이름·설명·소재/원료 원문, 태그, 후기 | 단위당 가격, 배변패드 규격·매수, 피부 민감도 적합성 |
| 리빙·식기 `living` | 이름·설명·재질, 상품 후기 | 하우스 내경·계단 높이·식기 용량이나 반려견 체중별 허용 범위 |
| 장난감·훈련 `toy` | 상품 종류·태그·재질, 후기 | 내구성·세척 가능 여부·크기에 따른 위험을 일관되게 판정하기 |

## 3. 지금 실제로 읽는 경로

- **일반 검색:** [`products/service.py`](../backend/app/products/service.py)의 `list_products()`는 상품명·브랜드·개별 태그를 부분 검색한다. `search_keywords`와 `description`은 검색하지 않는다. 상세의 `get_product()`는 `description`과 실측·옵션·원료를 반환한다.
- **추천 후보와 선호:** [`recommendations/ports.py`](../backend/app/recommendations/ports.py)의 `load_visible_products()`는 노출 상품의 치수·활성 옵션·원료·태그·판매자 검색어를 가져온다. `description`은 `None`으로 두고, `raw_materials`는 싣지만 현재 판정에서는 쓰지 않는다. [`checks/traits.py`](../backend/app/recommendations/suitability/checks/traits.py)의 `match_traits()`는 태그와 판매자 검색어를 함께 비교하므로 검색어 일치도 `선호 반영` 근거가 될 수 있다. 반면 [`categories/snack.py`](../backend/app/recommendations/suitability/categories/snack.py)의 `inspect()`는 요청과 등록 태그가 일치할 때만 훈련용 간식이라는 근거를 붙인다.
- **치수와 재고:** `judge_size_via_service()`가 상품 유형별 치수 판정을 연결한다. [`checks/stock.py`](../backend/app/recommendations/suitability/checks/stock.py)의 `option_availability()`는 해당 `size_id`에 연결된 옵션이 없으면 `unlinked`, 연결된 옵션이 모두 품절이면 `sold_out`, 하나라도 재고가 있으면 `available`을 반환한다.
- **원료와 구매 이력:** [`checks/ingredients.py`](../backend/app/recommendations/suitability/checks/ingredients.py)의 `judge_registered_allergy()`는 등록 알레르기를 확인하고 `judge_recommendation_allergy()`는 요청한 제외 원료까지 대조한다. `build_db_ports()`는 계정 구매 기록을 읽으며 사료·간식 이외 구매 상품은 평가에서 제외한다. 계정 구매 기록만으로 특정 반려견이 사용했는지는 알 수 없다.
- **후기:** `_read_reviews_from_db()`는 몸무게가 가까운 후기를 골라 정렬에 쓴다. 견종·가슴둘레·착용 옵션은 비교하지 않고 `source`로 예시 후기를 걸러내지도 않는다. 저장된 요약은 상품별 최신 것을 읽어 현재 표본과 같은 `review_key`인지 확인하지 않으므로, 결과에 ‘비슷한 아이 후기’로 붙이기 전에 표본 일치를 확인해야 한다.
- **사용자 화면:** `/pet-agent`의 [`api.ts`](../frontend/src/features/pet-agent/api.ts)는 모의 파서와 예시 카탈로그를, 메인은 [`homeData.ts`](../frontend/src/features/catalog/homeData.ts)의 `getPersonalizedHomeItems()`를 사용한다. 위 백엔드 초안의 데이터 소비가 이 화면에 연결된 상태는 아니다.

## 4. 검증 참고: 로컬 시드 상태

`products.is_active = true`이고 판매자 상태가 `pending_review`가 아닌 상품 174개 기준. 상품 수이며, 치수 행·후기가 있다고 해서 판정이나 개인화가 가능하다는 의미는 아니다.

| 카테고리 | 노출 상품 | 태그 있음 | 사이즈 행 있음 | 코드가 연결된 원료 1개 이상 | 후기 있음 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `clothes` | 44 | 43 | 17 | 0 | 31 |
| `outdoor` | 20 | 20 | 0 | 0 | 18 |
| `food` | 22 | 22 | 0 | 18 | 21 |
| `snack` | 29 | 29 | 0 | 21 | 24 |
| `health` | 20 | 20 | 0 | 2 | 20 |
| `hygiene` | 15 | 15 | 0 | 0 | 15 |
| `living` | 12 | 12 | 0 | 0 | 8 |
| `toy` | 9 | 9 | 0 | 0 | 9 |
| `gear` (예전 코드) | 3 | 3 | 2 | 0 | 2 |

- **산책 단서:** 의류 44개 중 산책 태그(`산책`·`산책용`·`walking` 정확 일치)가 있는 상품은 **1개**. 상세 텍스트에 ‘산책’이 나오는 상품은 **6개**이며 이 6개는 산책 태그가 없다. 예를 들어 **베일리펫 스노우팝 코튼블루**는 설명에 “겨울 산책에 어울리는 조끼 모양의 패딩이에요.”라고 적혀 있지만 태그에는 없다. 상세의 언급 6건에는 신발과 단순 홍보 문구도 포함돼 있어 6개 모두를 산책 의류로 간주할 수 없다.
- **구매까지 판정할 수 있는 데이터:** 의류 17개에 사이즈 행이 있고, 15개는 옷 실측으로 목·가슴·등이 모두 채워진 사이즈가 적어도 하나 있다. 그 사이즈에 재고 있는 활성 옵션까지 연결된 상품은 **4개**. 그중 산책 태그가 있는 상품은 1개, 태그 없이 설명에 산책이 나오는 상품은 2개다. 이 수치는 특정 반려견의 `fit` 판정을 적용하기 전이다.
- **판매자·후기·카테고리:** 로컬 `seller_product_configs`·`seller_inquiries`·`review_summaries`는 각각 0행이었다. 후기는 수집 1,816건과 예시 58건이며 `pet_id`와 `order_item_id`가 모두 연결된 후기는 0건이다. 코드의 신규 카테고리는 [시드](../backend/app/codes/seed.py)상 8종이지만 로컬 `common_codes`에는 예전 `gear`·`supplement`도 남아 있다. 문서의 `PRODUCT_TAG` 37종은 전환 계약이고 로컬 `common_codes`에는 해당 그룹이 아직 비어 있다.

## 5. B-1에 주는 근거

태그가 채워져 있다는 전제에서 `walking`을 등록된 산책 용도 신호로 쓸 수 있다. 판매자 검색어와 상세 문구는 검색에 사용하는 단서이고, 실측과 연결된 옵션 재고로 특정 반려견이 입을 수 있는지와 현재 주문할 수 있는지를 각각 확인한다. [B-1](recommendation-plan.md#b-후보-탐색)에 따라 **용도·치수·재고를 모두 확인한 상품이 0건이면 일반 의류를 자동으로 보여주지 않고**, 막힌 이유와 다음 행동을 안내한다.
