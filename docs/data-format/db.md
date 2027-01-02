# 공통 DB

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

## ✅ 표와 칸

표와 칸 목록은 여기에 적지 않습니다. 코드와 문서가 서로 달라지는 것을 막기 위해서입니다.

| 볼 것 | 위치 |
| --- | --- |
| 강아지 | `backend/app/pets/models.py`, `backend/app/pet_changes/models.py`(대화에서 말한 변화), `backend/app/pet_models/models.py` |
| 상품 | `backend/app/products/models.py`, `backend/app/product_models/models.py`(3D 옷) |
| 후기 | `backend/app/reviews/models.py` |
| 주문 | `backend/app/orders/models.py` |
| 회원 | `backend/app/users/models.py`. `account_type`은 `buyer`(소비자)와 `seller`(판매자) 중 하나이며 가입할 때 정하고 바꾸지 않는다. 판매자는 주문과 반려견 등록을, 소비자는 가게 만들기를 할 수 없다 |
| 회원 배송지 | `backend/app/users/models.py`의 `user_addresses`. 회원당 최대 10개이며 첫 등록 시 기본 배송지로 지정한다. `is_default`가 참인 행은 `user_id`별로 최대 한 개만 허용한다. 회원 삭제 시 함께 삭제하며 기존 주문 주소는 변경하지 않는다. [배송지 규칙](order.md) |
| 판매자센터 | `backend/app/seller/models.py` |
| 미용실·호텔·동물병원 | `backend/app/places/models.py`. JSON 칸의 형식은 [가게 DB 제안서](../store-db-proposal.md) |
| 공공데이터 인허가·갱신 실행 기록 | `backend/app/place_sync/models.py`. 인허가별 현재 상태와 실행별 결과를 관리한다. |
| 업체 찜 | `backend/app/place_favorites/models.py`의 `place_favorites`. 회원과 업체 조합(`user_id`, `place_id`)은 고유하다. 비공개 업체는 찜 목록에서 제외하며 기존 찜은 해제할 수 있다. |
| 개개팅 | `backend/app/penpals/models.py`(참여, 연결, 편지, 차단, 신고) |
| 커뮤니티 | `backend/app/community/models.py`(글, 사진, 상품 태그, 좋아요·저장, 신고) |
| AI 건강 상담 | `backend/app/consults/models.py`(상담, 근거 자료, 수의사 자격, 단골 병원). JSON 칸의 형식과 상태를 계산하는 방법은 [상담 DB 제안서](../consult-db-proposal.md) |
| 미용·숙박 기록 | `backend/app/visit_records/models.py`의 `visit_records`. 이용을 마친 예약 하나에 가게가 남긴 기록 하나다. 칸과 `checks`의 값은 [미용·숙박 기록 제안서](../visit-record-proposal.md) |
| 산책 모임 | `backend/app/walks/models.py`(모임, 참가, 공지, 신고). 산책 성향은 `pets`의 `walk_*` 칸 |
| 공통코드 | `backend/app/codes/models.py`, 값은 `backend/app/codes/seed.py` |
| 대화 저장소 | ✅ `4af950525ca8`에서 `pet_agent_harness` 스키마를 만들고 `8c921b3e6af4`에서 `PostgresConversationStore`의 표 4개와 인덱스를 준비한다. 기존 기록은 유지하며, 어느 표에든 데이터가 있으면 다운그레이드를 중단한다. |

표를 고치는 규칙은 최상위 `AGENTS.md`의 "공통 DB"를 따릅니다. 승인 없이 고치지 않습니다.

## ✅ 공공데이터 인허가와 갱신 실행 기록

- `place_sync_logs`는 비교(`dry_run`) 또는 반영(`apply`) 시도마다 한 행을 둔다. 재시도도 별도 실행이다. 상태는 `running`, `success`, `failed`, `pending_review`로 구분한다.
- `place_licenses`는 출처, 인허가 업종, 관리번호 조합이 고유하다. 관리번호는 앞자리 0을 보존하도록 문자열 전체를 사용한다. 기존 `places.source_key`를 인허가 번호로 바꾸지 않는다.
- 겸업 업체에는 인허가 여러 건을 연결할 수 있다. 업종은 `grooming`, `boarding`, `hospital`로 구분한다. 위탁관리업(`boarding`) 등록만으로 호텔 서비스 제공 여부를 판단하지 않는다.
- 연결 상태는 `pending`, `matched`, `excluded` 중 하나다. `matched`에는 업체가 필요하다. 영업 상태(`active`, `suspended`, `closed`, `unknown`)와 지도 공개 여부(`places.is_active`)는 별개다.
- `last_seen_run_id`는 마지막 관측 실행만 참조한다. 실행별 집계만으로는 업체별 과거 변경 내역을 복원할 수 없다.
- ✅ #735 신규 등록은 인허가 식별자별로 한 번만 수행한다. 공개한 업체는 별도 고유 키를 발급하고 `matched`로 연결한다. 자동 등록 보류 건은 `place_id`가 없는 `pending`과 `new-place:`로 시작하는 `match_reason`으로 구분한다. [등록 조건과 재검사](../../backend/app/place_sync/README.md#신규-업체-자동-등록-및-재검사-735)를 참고한다.
- 2027-01-02 이정욱이 팀 동의를 확인해 #737에 반영한 기준이다. 복구 실행 담당자는 별도로 지정한다.
- 검토를 마친 `excluded` 인허가는 누락 집계에 남기되 반영 중단에서 제외한다. [누락 검토와 재개 절차](../../backend/app/place_sync/README.md#인허가-누락-검토와-반영-재개)를 따른다.
- ✅ 인허가 누락·무결성 오류 또는 자동 갱신 대상 중 변경 후보가 5% 이상이거나 100곳 이상이면 반영을 중단하고 수동 검토한다. 겸업 업체는 한 번만 센다. 업체·예약·찜은 그대로 둔다.
- ✅ 수집 실패와 대량 변경은 개발용 Discord 웹훅으로 알린다. 업체 반영 이력의 `input_manifest.backup`에 변경 전후 값을 30일간 보관하고 이후 정기 정리에서 복구본만 제거한다.

## ✅ 미용·호텔 예약 (`reservations`)

[예약 모델](../../backend/app/reservations/models.py) · 마이그레이션 `27f6e3c89da1`. 한 행은 반려견 한 마리의 서비스 예약 한 건이다.

✅ 미용 방문일과 호텔 입실일은 한국 날짜 기준 오늘부터 90일 뒤까지 선택할 수 있다. 호텔은 입실일부터 최대 30박이며 퇴실일은 숙박일 수에 포함하지 않는다. 견적과 예약 신청 모두 같은 상한을 적용한다.

| 칸 | 의미 |
| --- | --- |
| `id`, `user_id`, `pet_id`, `service_id` | 예약 ID와 `users`, `pets`, `place_services` 참조. 업체는 서비스의 `place_id`로 찾는다. |
| `start_at`, `end_at` | 미용 시작·종료 또는 호텔 입실·퇴실 시각. 같은 반려견은 업체와 업종에 관계없이 유효한 대기·확정 예약과 겹칠 수 없다. 종료 시각과 다음 시작 시각이 같으면 겹치지 않는다. |
| `booking_mode`, `approval_expires_at` | 신청 당시 확정 방식. 즉시 확정(`auto`)은 기한이 없고 승인형(`manual`)은 신청 24시간 후와 이용 시작 중 이른 시각을 저장한다. |
| `status`, `decided_at`, `rejection_reason` | 대기 `pending`, 확정 `confirmed`, 거절 `rejected`, 취소 `canceled`, 완료 `completed`, 노쇼 `no_show`. 확정·거절 시각과 거절 사유를 기록한다. |
| `total_price`, `quote_snapshot`, `selected_options`, `request_note` | 원 단위 견적 총액, 신청 당시 가격·이용 조건·취소 규정·동의 기록, 직접 선택한 옵션, 요청사항. |
| `canceled_at`, `canceled_by`, `cancellation_reason` | 취소 시각·주체(`user`, `seller`, `system`)·사유. 기한이 지난 대기는 저장 전에도 조회 시 `canceled`와 `system`, `approval_timeout`으로 표시한다. |
| `completed_at`, `no_show_at`, `created_at`, `updated_at` | 완료·노쇼 처리 시각, 생성·수정 시각. |

## ✅ 알아 둘 것

- DB의 칸 이름은 `weight_kg`처럼 쓰고, 화면에 보낼 때는 `weightKg`로 바뀝니다. DB의 `id`는 화면에서 `productId`, `petId`처럼 부릅니다.
- `order_items`의 `name`과 `unit_price`는 주문할 때의 값을 남겨 둡니다. 나중에 상품 가격이 바뀌어도 주문 내역은 그대로여야 합니다.
- `product_sizes`는 옷의 치수, `product_options`는 살 때 고르는 것과 재고입니다. 색이 달라도 M의 치수는 한 번만 저장하고 `size_id`로 이어 씁니다. 옵션이 없는 상품도 "단일 상품" 한 줄을 넣습니다.
- 모아 온 후기는 주문이 없으므로 `order_item_id`를 비워 둡니다. 값이 있으면 주문한 상품 하나에 후기 하나만 쓸 수 있습니다.
- `product_changes`는 해당 기능을 시작할 때 만듭니다. 예약·개개팅·상품 알림은 [공통 알림 함수](../../backend/app/notifications/README.md)를 사용합니다.
- **표로 만들지 않는 것**: 사이즈 판정, 간식 판정, 추천 결과는 그때그때 계산합니다. 저장하면 몸무게가 바뀌어도 옛날 결과가 남습니다. 구매 기록은 주문에서 꺼냅니다.
- **DB가 막는 값**: 0 이하의 치수·몸무게·수량, 0보다 작은 가격·재고·금액. 모르는 치수는 null로 둡니다.
- **목록 칸**: `tags`, `pros`, `cons`는 null로 저장할 수 없습니다. 내용이 없으면 빈 목록 `[]`로 둡니다.
- **취향 칸**: `preferences`도 null로 저장할 수 없습니다. 내용이 없으면 `[]`가 아니라 `{"like": [], "dislike": []}`로 둡니다.
- **지울 때**: 강아지를 지우면 알레르기, 강아지 사진, 대화에서 말한 변화는 함께 지우고, 후기와 커뮤니티 글은 남기고 `pet_id`만 비웁니다. 후기를 지우면 후기 사진도 지웁니다. 강아지나 주문이 있는 회원은 바로 지울 수 없습니다. 개개팅 연결을 지우면 편지도 함께 지우고, 신고에 복사한 편지는 남깁니다. 개개팅 연결에 쓰인 강아지와 회원, 신고에 적힌 회원도 바로 지울 수 없습니다. 산책 모임을 지우면 참가와 공지도 함께 지우고, 신고에 복사한 내용은 남깁니다. 산책 모임을 열거나 참가한 회원과 강아지, 산책 모임 신고에 적힌 회원도 바로 지울 수 없습니다. 커뮤니티 글을 지우면 사진, 상품 태그, 좋아요·저장, 신고도 함께 지웁니다. 글이나 커뮤니티 신고를 남긴 회원은 바로 지울 수 없습니다. 강아지를 지워도 상담은 남기고 `pet_id`만 비웁니다. 상담이 있거나 근거 자료를 검토한 회원은 바로 지울 수 없고, 회원을 지우면 단골 병원은 함께 지웁니다. 미용·숙박 기록이 있는 예약도 바로 지울 수 없습니다.

## 나중에 만들 표 (제안)

아직 DB에 없습니다. 그 기능을 시작할 때 확인받고 만듭니다.

| 순서 | 표 | 한 줄이 뜻하는 것 | 주요 칸 | 가리키는 표 | 담당 제안 |
| --- | --- | --- | --- | --- | --- |
| 나중에 | `product_changes` | 상품 수정 한 번 | `id`: 변경 번호<br>· `product_id`: 어느 상품인지<br>· `changes`: 바뀐 항목의 전과 후(`JSONB`). 예: 원료 "연어" → "연어, 닭고기"<br>· `changed_by`: 누가 바꿨는지<br>· `created_at`: 바꾼 시각 | `products`, `users` | 미정 (상품 수정 기능을 만드는 사람) |
| ✅ | `notifications` | 한 사람에게 보낸 알림 하나 | `id`, `user_id`, `event_key`, `type`, `message`, `link`, `read_at`, `created_at`, `updated_at` · 수신자와 이벤트 키 조합은 고유하며 읽기 전에는 `read_at`이 null | `users` | 보호자·예약 측 |

## ✅ 공공데이터 미용실·호텔 체험 예약

- 공개 중이고 원본 키와 주소·좌표가 있는 미용실·위탁호텔에서 체험한다. ✅ 동물병원 진료 체험 예약은 승인됐다. 마이그레이션 `52b6676c608d`에서 `hospital`을 허용한다. API는 공개 공공데이터 병원의 진료 한 종류를 제공한다. 예시 운영시간은 09:00~20:00, 진료는 30분 단위이며 정원은 보호자별 1자리다. 증상은 `request_note`에 저장한다. 금액 0은 체험 진료비 미정의 저장값이며 견적에 ‘진료 후 결정’을 안내한다. 병원 상세에서 진료 예약을 신청하고 마이페이지에서 조회·취소한다. `isDemo`는 계속 false다. 업체 목록·상세의 `trialAvailable`로 체험 가능 여부를 구분한다.
- 실제 정보와 체험용 예시를 구분해 보여 준다. 신청 버튼 위와 완료 화면에서 실제 업체에 전달되지 않는다고 안내한다. 마이페이지 예약 목록·상세와 보호자 알림에도 체험 예약임을 표시하고 같은 안내를 제공한다. 신청하면 즉시 확정하고 시작 전까지 취소할 수 있다. 업체에는 알림이나 결제 요청을 보내지 않는다. 후기는 기존 가상 업체에만 허용한다.
- 예시 운영시간은 매일 09:00~20:00이다. 미용 90분 45,000원, 호텔 1박 40,000원(15시 입실·12시 퇴실)이다. 업체 ID와 업종으로 체험 서비스 ID를 정하고 첫 예약 때만 서비스 행을 생성한다. 예약 당시 명칭·금액과 `isTrial`은 `quote_snapshot`에 남긴다.

- ✅ 체험 정원은 보호자별로 계산한다. 같은 계정의 반려견은 미용 1자리와 호텔 5실을 공유한다. 가상 업체는 모든 보호자의 예약을 함께 센다.
- ✅ 예약 목록·상세의 `isTrial`은 예약 당시 값이며 기존 예약에 값이 없으면 false다. 이 값이 참일 때만 목록과 상세에 체험 예약 안내를 표시하고 목록 금액 앞에 ‘예시 요금’을 붙인다.

### 공공데이터를 갱신할 때

`backend/`에서 검토를 마친 업체 JSON 배열을 사용한다. 지도 비교용 GeoJSON의 분석용 키를 직접 사용하지 않는다. 같은 업체의 원본 키가 바뀌었다면 먼저 기존 `source_key`와 대조해 같은 키로 정규화한다. 이름이나 주소만으로 합치지 않는다.

```json
[{"source_key":"example:123","name":"예시 업체","categories":["grooming"],"address":"서울","latitude":37.5,"longitude":127.0,"is_active":true}]
```

1. `uv run python -m app.places.refresh places.json`으로 입력과 DB 제약을 검증한다. 기본 실행은 트랜잭션을 롤백한다.
2. 실제로 반영할 때만 명령 뒤에 `--apply`를 추가한다. 같은 키는 기존 행을 갱신하고 다른 키는 신규 행을 만든다. 신규 업체는 `is_active`를 생략하면 비공개다.
3. 선택 항목인 `phone`, `description`, `business_hours`, `is_active`는 기존 행에서 생략하면 유지된다. 파일에 없는 업체는 변경하지 않는다. 폐업을 확인한 업체는 삭제하지 않고 기존 키로 `is_active: false`를 보낸다. 비공개 동안 찜은 목록에서만 숨겨지고 예약 내역은 계속 조회·취소할 수 있다.
