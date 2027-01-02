# 가게 DB 제안서 (1단계 입점)

> ✅ **2026-12-30 담당자(silverzzo)가 새 표 3개와 계산 규칙 3가지를 승인했다.** 같은 날 팀원이 남은 칸에 모두 동의했고, 팀원이 제안한 `places.is_demo`도 추가로 승인받았다. 표나 칸이 달라지면 다시 승인받는다.
>
> 기능 설명은 [설계 문서](store-platform-design.md)에 있다.
>
> 2026-12-30: 예약 담당 팀원의 [노션 설계](https://app.notion.com/p/446f1d47335580df8d83e70deebba305)를 읽고 표 이름과 구조를 팀원 안에 맞춰 다시 썼다. 팀원 안과 다른 부분은 [팀원 안에서 바꾸는 것](#팀원-안에서-바꾸는-것)에 모았다. 모두 팀원이 동의했다.

## 한눈에 보기

새 표 3개를 만든다. **기존 표는 고치지 않는다.**

| 표 | 한 줄이 뜻하는 것 |
| --- | --- |
| `places` | 장소 하나. 입점한 미용실·호텔과 공공데이터의 동물병원까지 함께 담는다 |
| `place_services` | 미용 메뉴 하나 또는 호텔 객실 유형 하나. 요금과 추가금도 담는다 |
| `service_availability` | 휴무나 수량 변경처럼 평소와 다른 기간 하나 |

연결: `seller_stores → places → place_services → reservations`. `reservations`, `notifications`, `place_favorites`, `place_reviews`는 팀원이 만든다.

## 다른 방법과 비교

| 방법 | 장점 | 단점 |
| --- | --- | --- |
| 지금 표만 쓰기 | DB 변경 없음 | 업종, 요금, 영업시간을 저장할 곳이 없다 |
| `seller_stores`에 칸 추가 (처음 제안) | 표가 하나 적다 | 판매자가 없는 동물병원과 공공데이터 업체를 담을 수 없다 |
| **`places`를 새로 만들기 (추천)** | 지도, 예약, 입점이 같은 장소를 쓰고 기존 상품 가게에 영향이 없다 | 가게 이름이 `seller_stores`와 `places` 두 곳에 있다. 보호자에게는 `places.name`만 보여 준다 |

요금과 추가금은 표로 나누지 않고 JSON으로 둔다. 항상 서비스와 함께 통째로 읽고 고치며, 다른 표가 요금 한 줄을 가리킬 일이 없기 때문이다. 대신 DB가 잘못된 요금을 막지 못하므로 **화면, AI, 예시 데이터가 모두 같은 검사 함수를 거쳐 저장한다.**

## 표와 칸

세 표 모두 UUID `id`와 `created_at`, `updated_at`이 있다. "비움"은 null을 허용한다는 뜻이다.

### `places`

| 칸 | 타입 | 뜻 |
| --- | --- | --- |
| `store_id` | UUID → `seller_stores`, 비움 | 운영하는 판매자. 판매자가 없는 장소는 비움. 병원도 연결할 수 있지만 예약은 받지 않는다 |
| `name` | 글자 | 장소 이름 |
| `categories` | 글자 목록(JSONB) | `grooming`, `hotel`, `hospital`. 사장님이 등록하는 가게는 하나만 담는다(2027-01-01 결정, 서버가 검사). 공공데이터 업체는 미용실과 호텔을 함께 담을 수 있다 |
| `description`, `phone` | 글자, 비움 | 소개, 전화 |
| `address` | 글자, 비움 | 주소 |
| `latitude`, `longitude` | 숫자, 비움 | 지도 위치 |
| `business_hours` | JSONB, 비움 | 요일별 영업시간과 쉬는 시간, 공공데이터 원문. 모르면 비움 |
| `check_in_time`, `check_out_time` | 시각, 비움 | 호텔 입실·퇴실 기준 시각 |
| `grooming_capacity` | 정수, 비움, 0보다 큼 | 미용실이 같은 시간에 받는 마릿수 |
| `booking_mode` | 글자, 비움 | `auto` 즉시 확정, `manual` 승인 후 확정. 병원은 비움 |
| `requirements` | 글자 목록(JSONB), 기본 `[]` | 보호자가 확인할 이용 조건 |
| `cancel_policy` | 글자, 비움 | 취소 규정 |
| `s3_key` | 글자, 비움 | 대표 사진 |
| `image_keys` | 글자 목록(JSONB), 기본 `[]` | 추가 사진 |
| `is_active` | 참·거짓, 기본 거짓 | 목록에 보이는지. 입점에서는 "공개"를 뜻한다 |
| `is_demo` | 참·거짓, 기본 거짓 | 가상 업체인지. 공공데이터 미용실·호텔의 체험 예약은 거짓을 유지한다. 신청 버튼 위와 완료 화면에서 실제 업체에 전달되지 않는다고 안내한다. 마이페이지 예약 목록·상세와 보호자 알림에도 체험 예약임을 표시하고 같은 안내를 제공한다. 지금은 입점 화면으로 등록한 가게도 서버가 참으로 저장한다 |
| `source_key` | 글자, 비움, 중복 금지 | 공공데이터의 고유 번호. 사장님이 직접 등록했으면 비움 |
| `kakao_place_id`, `tags`, `is_24_hours`, `verified_at` | 팀원 안 그대로 | 지도와 병원 화면이 쓴다. `verified_at`은 운영 정보를 확인한 시각이고 수의사 자격과 관계없다 |

- 작성 중인 가게도 저장해야 하므로 주소와 좌표 등은 비울 수 있다. **공개할 때 필요한 값이 다 있는지 코드로 검사한다.**
- 좌표는 사장님이 주소를 넣으면 화면에서 카카오맵의 주소 검색으로 바꾼다. 팀원이 쓰는 카카오맵 SDK에 있는 기능이라 새 패키지는 필요 없다. 팀원과 같은 카카오 앱을 쓴다. 화면은 JavaScript 키, 백엔드에서 바꿀 때는 REST API 키를 쓴다(합의)
- DB는 한 판매자가 장소를 여러 개 가질 수 있게 두고, 첫 버전 화면은 하나만 등록하게 한다.

`business_hours` 예시 (`weekday`는 0이 월요일, 빠진 요일은 휴무):

```json
{
  "hours": [
    {"weekday": 0, "open": "10:00", "close": "19:00", "breaks": [{"start": "13:00", "end": "14:00"}]}
  ],
  "raw": "월 10:00~19:00"
}
```

### `place_services`

| 칸 | 타입 | 뜻 |
| --- | --- | --- |
| `place_id` | UUID → `places` | 어느 장소인지 |
| `service_type` | 글자 | ✅ `grooming`, `hotel`, `hospital`(진료 예약용) |
| `name` | 글자 | 예: "전체 미용", "스탠다드룸" |
| `description` | 글자, 비움 | 설명 |
| `price` | 정수, 0 이상 | 미용은 1회, 호텔은 1박 가격(원) |
| `duration_minutes` | 정수, 비움, 0보다 큼 | 미용 소요 시간. 호텔은 비움 |
| `capacity` | 정수, 비움, 0보다 큼 | 호텔 객실 수. 미용은 `places.grooming_capacity`를 쓰므로 비움 |
| `weight_pricing` | JSONB, 비움 | 체중 구간별 요금. 비우면 전 체중이 `price`로 같다 |
| `extra_options` | JSONB, 기본 `[]` | 추가금 목록 |
| `s3_key` | 글자, 비움 | 메뉴·객실 사진 |
| `is_active` | 참·거짓, 기본 참 | 예약을 받는지. 예약 기록이 있을 수 있어 지우지 않고 끈다 |

`weight_pricing` 예시:

```json
[
  {"overKg": null, "maxKg": 5, "price": 45000, "durationMinutes": 90},
  {"overKg": 5, "maxKg": 10, "price": 60000, "durationMinutes": 120}
]
```

- `overKg` **초과**, `maxKg` **이하**다. 5kg인 아이는 첫 구간에만 들어간다.
- 마지막 구간의 `maxKg`이 체중 제한이다. 제한이 없으면 null이다.
- 구간이 있으면 계산에는 구간의 값만 쓴다. `price`에는 서버가 가장 싼 구간의 가격을 넣어 "45,000원부터"로 보여 준다.
- 호텔 구간에는 `durationMinutes`를 null로 둔다.

`extra_options` 예시:

```json
[
  {"id": "(UUID)", "name": "이중모", "amountType": "fixed", "amount": 10000, "extraMinutes": 30,
   "applyMode": "auto", "autoRule": "double_coat"},
  {"id": "(UUID)", "name": "설 연휴", "amountType": "percent", "amount": 20,
   "applyMode": "auto", "autoRule": "date_range", "startsOn": "2027-02-06", "endsOn": "2027-02-09"},
  {"id": "(UUID)", "name": "단독 케어", "amountType": "fixed", "amount": 10000, "isPerNight": true,
   "applyMode": "guardian"},
  {"id": "(UUID)", "name": "털 엉킴", "amountType": "hourly", "amount": 20000, "applyMode": "onsite"}
]
```

| 항목 | 값 |
| --- | --- |
| `amountType` | `fixed` 정액, `percent` %, `hourly` 시간당 |
| `applyMode` | `auto` 자동 계산, `guardian` 보호자 선택, `onsite` 현장 확인 |
| `autoRule` | `breed` 견종(`breedCodes`에 `BREED` 코드 목록), `double_coat` 이중모, `date_range` 날짜(`startsOn`~`endsOn`) |

- 여러 객실에 같은 할증을 넣을 때는 화면의 "모든 서비스에 적용"으로 복사한다.
- ✅ 시간당은 `onsite`에만 쓴다. 예약할 때는 몇 시간인지 몰라 금액을 확정할 수 없다.
- ✅ % 계산에서 1원 미만은 버린다.

### `service_availability`

평소 일정은 영업시간과 기본 수량으로 계산한다. 평소와 **다를 때만** 이 표에 한 줄을 넣는다.

| 칸 | 타입 | 뜻 |
| --- | --- | --- |
| `place_id` | UUID → `places` | 어느 장소인지 |
| `service_id` | UUID → `place_services`, 비움 | 특정 메뉴·객실만 바꿀 때. **비우면 장소 전체 휴무**라서 메뉴마다 반복해 저장하지 않는다 |
| `starts_at`, `ends_at` | 시각(시간대 포함) | 적용 기간. 끝이 더 늦어야 한다 |
| `capacity` | 정수, 기본 0, 0 이상 | 그 기간에 받을 수량. 0이면 예약을 받지 않는다 |
| `reason` | 글자, 비움 | 사장님만 보는 메모 |

- 기간이 겹치면 더 적은 수량을 쓴다. 그래서 업체 전체 휴무(0)가 개별 서비스 일정보다 우선한다(합의).
- 호텔의 숙박일은 그날의 입실 시각이 기간 안에 있으면 적용한다. 그래야 하루 휴무가 전날 밤 숙박까지 막지 않는다.
- ✅ `service_id`를 비우면 `capacity`는 0만 저장한다. 미용과 호텔을 모두 닫는다는 뜻이다. 수량을 바꾸려면 `service_id`를 정한다. 업체 전체의 동시 미용 수를 하루만 바꾸는 기능은 첫 버전에 넣지 않는다. DB가 막지 못하므로 저장하는 코드에서 검사한다.
- 이미 들어온 예약은 자동으로 취소하지 않고, 저장하기 전에 겹치는 예약을 보여 준다.
- ✅ 영업시간에서 빠진 요일에 호텔은 입실·퇴실만 받지 않고, 묵는 아이는 계속 숙박한다.

## 팀원 안에서 바꾸는 것

| 팀원 안 | 이 제안 | 이유 | 팀원 |
| --- | --- | --- | --- |
| `weight_pricing`은 미용 요금만 | 호텔에도 쓰고 구간별 소요 시간 추가 | 호텔도 체중별로 요금이 다르고, 미용은 체중에 따라 걸리는 시간이 다르다 | 동의 |
| `extra_options`는 ID, 이름, 요금, 추가 시간 | 단위, 적용 방식, 자동 적용 조건 추가 | %와 시간당 요금, 견종·날짜 자동 계산이 필요하다 | 동의 |
| 미용 동시 예약 수의 칸이 없음 | `places.grooming_capacity` 추가 | 메뉴가 달라도 업체 전체로 세기 때문이다 | 동의 |
| `service_availability`에 날짜마다 저장 | 휴무·수량 변경 같은 예외만 저장. 우리가 만든다 | 영업시간과 두 번 입력하지 않는다 | 동의 |
| `service_availability`는 서비스와 날짜마다 한 줄 | `place_id`와 기간을 쓰고 `service_id`는 비울 수 있음 | 업체 전체 휴무나 특정 시간 막기를 한 줄로 저장한다 | 동의 |
| `on_site_fee_notes` 칸 | 만들지 않음 | `onsite` 추가금에서 견적의 `onSiteFeeNotes`를 만든다 | 동의 |
| `source_key` 필수 | 비움 허용 | 사장님이 직접 등록한 가게에는 원본이 없다 | 동의 |
| 주소와 좌표 필수 | 비움 허용, 공개할 때 검사 | 작성 중인 가게를 저장해야 한다 | 동의 |
| `rating` 칸 | 만들지 않음 | 후기에서 계산하면 된다. 느려지면 그때 추가한다 | 동의 |
| `requirements`, `cancel_policy` 없음 | 추가 | 이용 조건과 취소 규정을 보여 줘야 한다 | 동의 |
| 가상 업체 표시 없음 | `places.is_demo` 추가 | 가상 업체는 일반 예약·후기를 제공하고 공개 공공데이터 미용실·호텔은 체험 예약과 예시 요금만 제공한다 | 팀원 제안 |

예외를 조회하고 저장하는 판매자 API는 장소 전체도 다뤄야 하므로 `/api/seller/services/{id}/availability` 대신 `/api/seller/places/{id}/availability`를 쓰고 우리가 만든다. 보호자가 보는 `GET /api/places/{id}/availability`는 그대로 팀원이 만든다.

## 저장하지 않는 것

- **계산한 가격:** 매번 계산한다. 예약 당시 금액은 팀원의 `reservations`에 남긴다.
- **AI가 읽은 요금표 초안과 원본 사진:** 사장님이 확인한 값만 저장한다. 확인 전에 새로고침하면 사진을 다시 올려야 한다.
- **이중모 견종 목록:** 가게마다 다르지 않으므로 코드에 둔다.
- **AI 점검 결과:** 공개할 때마다 새로 검사한다.

## 영향받는 곳

| 대상 | 영향 | 할 일 |
| --- | --- | --- |
| 이미 저장된 데이터 | 없음. 새 표만 만든다 | 없음 |
| 판매자 센터 화면 (주로 Chan Park, ljw0320 작업) | `places`가 있는 계정은 메뉴와 첫 화면이 달라진다 | 바꾸기 전에 알린다 |
| `backend/app/seller/seed.py` | 미용실·호텔 계정도 `seller_stores` 한 줄이 필요하다. **지금은 가게가 하나라도 있으면 상품 예시 데이터를 넣지 않는다** | 데모 판매자 계정의 가게만 확인하도록 고친다 |
| `test_seller_shell.py`, `test_snack_verdicts.py` | 아무 가게나 하나를 골라 상품 가게로 쓴다 | 데모 판매자의 가게를 고르게 고친다 |
| 공개 사진 | 지금 업로드 함수가 저장한 사진은 15분짜리 주소로 열린다 | ❓ 가게 사진을 공개 주소로 열 수 있는지 S3 설정을 확인한다 |
| 예약 담당 팀원 | 예약 표가 `place_services`를 가리킨다. 공공데이터 정제와 `places` 적재도 팀원이 맡는다 | PR 리뷰를 받는다. dev에 합치면 팀원이 적재를 시작한다 |
| 모든 팀원 | dev를 받은 뒤 `uv run alembic upgrade head`가 필요하다 | 합친 뒤 알린다 |

DB 변경을 되돌리면 세 표에 저장한 장소와 요금은 사라진다.

## 승인 순서

1. ✅ 담당자(silverzzo)가 새 표 3개와 계산 규칙 3가지를 승인한다. (2026-12-30)
2. ✅ 팀원이 남은 칸에 동의했다. (2026-12-30)
3. PR로 팀원의 리뷰를 받아 dev에 먼저 합치고, 다른 팀원에게 DB 변경을 알린다.
