# 후기와 후기 요약 (담당: yeooonee)

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

## ✅ 정해진 것 (2026-12-26 dev)

아래 제안과 다르면 이쪽이 기준입니다.

- DB는 `backend/app/reviews/models.py`에 있습니다. 요약 표(`review_summaries`)도 이미 있습니다.
- `pros`와 `cons`는 DB에서 `null`이 될 수 없습니다. 요약하지 않았으면 DB에 줄을 만들지 않습니다. 아래의 "`null`로 둔다"는 화면에 보내는 형식 이야기입니다.
- 강아지 수를 세는 규칙은 `backend/AGENTS.md`에도 있는 규칙입니다.
- `answers`에 넣는 코드는 `seed.py`의 `REVIEW_SIZE`, `REVIEW_COMFORT`, `REVIEW_APPETITE`, `REVIEW_AFTER_EATING`, `REVIEW_KIBBLE_SIZE`, `REVIEW_SATISFACTION`에 있습니다. 사료·간식은 먹은 정도, 먹은 뒤, 알갱이 크기를 묻고, 영양제·건강은 먹은 정도와 먹은 뒤만 묻습니다. 사이즈가 있는 옵션을 산 상품은 사이즈와 착용감, 그 밖은 만족도와 착용감을 묻습니다.
- 속성 이름(`size`, `comfort`, `appetite`, `after_eating`, `kibble_size`, `satisfaction`, `shrink`, `static`, `put_on`, `other`)은 `seed.py`의 `REVIEW_ASPECT`에 있습니다. `answers`의 키와 `aspects`의 `aspect`에 씁니다. 값은 `REVIEW_` + 이름 대문자 분류에서 찾습니다(`size` → `REVIEW_SIZE`). `other`(기타)만 값이 공통코드가 아니라 글입니다.
- 후기 사진은 후기를 저장한 뒤 `POST /api/reviews/{reviewId}/images`로 한 장씩 올립니다(form의 `file` 칸, 후기 하나에 5장까지). 응답의 `imageUrls`에 올린 순서대로 들어갑니다. 후기를 지우면 사진도 지웁니다. 저장은 `app/core/storage.py`가 맡아, 로컬에서는 `backend/uploads/`에 저장됩니다.
- 사진 한 장은 `DELETE /api/reviews/{reviewId}/images/{imageId}`로 지웁니다. `imageId`는 후기 응답의 `imageIds`(`imageUrls`와 같은 순서의 사진 번호)에서 고릅니다. 자리가 아니라 번호로 지우므로 같은 요청이 두 번 와도 다른 사진은 지워지지 않고 404로 답합니다. 새로 올린 사진은 늘 맨 뒤에 옵니다.
- 후기 글의 속성(`aspects`)은 후기를 저장하거나 글을 고친 뒤, 응답을 보내고 나서 AI가 뽑습니다. 보호자는 AI를 기다리지 않습니다. 코드는 `backend/app/reviews/ai.py`에 있습니다.
  - 모양은 `[{ aspect, value, quote }]`입니다. `aspect`는 `REVIEW_ASPECT`, `value`는 그 속성의 답 코드, `quote`는 후기 글에 그대로 있는 말입니다. null은 아직 안 뽑음, `[]`는 뽑았는데 없음입니다.
  - AI가 값을 코드 대신 한글 이름("작았어요")으로 답하면 코드(`small`)로 바꿔 저장합니다. 공통코드에 없는 속성과 값, 후기 글에 그대로 있지 않은 인용은 버립니다. 목록에 없는 특징은 `aspect`를 `other`로, `value`를 30자 이내의 말로 저장하고 숫자 세기에 쓰지 않습니다.
  - 보호자가 답을 고른 속성도 글에서 다시 뽑습니다. 둘이 달라도 어느 쪽이 맞는지 고르지 않고 둘 다 남깁니다.
  - AI에게는 후기 글만 넘깁니다. AI가 붐비면(503 등) 2초, 5초 쉬었다가 다시 부르고, 그래도 안 되면 null로 둡니다. 후기 저장은 그대로 됩니다.
  - 속성을 채울 때 `updated_at`은 바꾸지 않습니다. 글을 고치면 `aspects`를 null로 되돌리고 다시 뽑습니다.
  - 실패해 null로 남은 후기는 요약 글을 만들 때 함께 다시 뽑습니다. 예시 후기나 모아 온 후기를 넣은 뒤에는 `uv run python -m app.reviews.ai`로 한꺼번에 채웁니다. `LLM_PROVIDER`, `LLM_MODEL`, API 키가 있어야 합니다.
  - 미리 뽑아 둔 속성 파일은 `uv run python -m app.reviews.import_aspects <파일>`로 넣습니다. AI를 부르지 않고, 속성이 null인 후기만 채웁니다. 기본은 검사만 하고, `--apply`를 붙여야 저장합니다.
- 비슷한 아이 요약은 `GET /api/products/{productId}/review-summary?petId=`로 받습니다(로그인 필요). 요약 글(`pros`, `cons`, `sizeOpinion`)은 저장된 것이 있을 때만 주고, 나머지는 저장하지 않고 조회할 때마다 계산합니다. 계산하는 값은 아래와 같습니다. 기준은 `backend/app/reviews/summary.py`에 있습니다.
  - `stage`: 3마리 이상 모인 가장 좁은 묶음. 사이즈가 있는 상품은 `breed_weight_chest` → `breed_weight` → `weight`, 그 밖의 상품은 `weight`만 봅니다. 3마리가 안 되면 null입니다. 그 강아지가 직접 쓴 후기는 뺍니다.
  - `counts`, `overallCounts`: 질문마다 답별 마리 수(예: `{ "size": { "just_right": 4 } }`). `counts`는 비슷한 아이만, `overallCounts`는 상품의 전체 후기입니다. 보호자가 고른 답으로 세고, 답이 없는 후기는 `aspects`의 값으로 셉니다.
  - `conflicts`: 고른 답과 `aspects`의 값이 다른 후기. `{ reviewId, aspect, answer, value, quote }`
  - `closeFit`: 가슴둘레가 2cm 이내인 아이들이 가장 많이 산 사이즈. `{ withinCm, dogCount, sizeLabel, sizeDogCount, justRightDogCount, smallDogCount, largeDogCount }`. 뒤의 셋은 그 사이즈를 산 아이 중 "딱 맞았어요", "작았어요", "컸어요"라고 답한 수입니다. 사이즈가 있는 상품에서 3마리 이상일 때만 있습니다. 없는 상품이면 404입니다.
- 요약 글은 `POST /api/products/{productId}/review-summary?petId=`로 만듭니다(로그인 필요). 응답은 위 조회와 같습니다. 상품 상세 화면만, 조회한 `stage`가 있고 `pros`가 null일 때 부릅니다. 콩이 화면의 상품 창은 저장된 요약 글에서 좋은 점과 아쉬운 점을 한 줄씩 보여 주기만 하고 부르지 않습니다. 코드는 `backend/app/reviews/ai.py`에 있습니다.
  - 이미 저장된 요약이 있거나, 비슷한 아이가 3마리가 안 되거나, 그중 글을 쓴 아이가 3마리가 안 되면 AI를 부르지 않습니다.
  - AI가 붐비면(503 등) 2초, 5초 쉬었다가 다시 부릅니다. 모두 합쳐 1분을 넘기지 않고, 그래도 안 되면 에러 대신 `pros`가 null인 요약을 줍니다.
  - `review_key`는 글이 있는 최근 후기 50개까지의 번호와 수정 시각으로 만듭니다. 후기가 바뀌면 새로 만듭니다. 프롬프트를 바꾸면 `review_summaries`를 비워야 다시 만듭니다.
- 몸무게 구간(2, 3, 4, 5.5, 7.5, 10, 15, 25kg 경계)과 가슴둘레 구간(5cm 폭)은 **임시 값**입니다. 후기를 넣고 세어 본 뒤 확정합니다.
- 후기 목록(`GET /api/products/{productId}/reviews`)에 `petId`를 보내면 그 강아지와 몸무게, 가슴둘레가 가까운 후기부터 줍니다(로그인 필요).
- 예시 후기는 `uv run python -m app.reviews.seed`로 넣습니다. 사이즈가 있는 옷 상품 5개까지, 상품마다 12개입니다.
  - 특정 상품의 예시 후기 파일은 `uv run python -m app.reviews.import_examples <파일>`로 넣습니다. `source`가 `example`인 후기만 받고, 이미 있는 후기는 그대로 둡니다. 기본은 검사만 하고, `--apply`를 붙이면 저장합니다.
- 판매자 답글은 `reviews`가 아니라 `seller_review_replies`에 저장합니다.

## 형식

| 이름 | 필드 |
| --- | --- |
| 후기 하나 | `reviewId`, `productId`, `source`, `createdAt`: string. `petId`, `orderItemId`, `answers`, `rating`, `content`, `breed`, `weightKg`, `chestCm`, `sizeLabel`, `aspects`: 없거나 모르면 null. `imageUrls`: string\[\], 최대 5장. `imageIds`: string\[\], `imageUrls`와 같은 순서의 사진 번호 |
| 비슷한 아이 요약 | `productId`, `petId`, `sampleCount`(몇 마리), `sourceReviewIds`: string\[\]. `pros`, `cons`: `{ text, reviewIds }[]`. 문장마다 그 말이 나온 후기 번호를 붙인다. 예: `{ "text": "따뜻해요", "reviewIds": ["후기1", "후기3"] }`. `sizeOpinion`: string 또는 null |

후기가 모자라 요약하지 않았으면 `pros`와 `cons`를 `null`로 둡니다. 지금 추천은 요약을 글 하나(`summary`)로 받습니다.

### review\_summaries 표 (제안) (AI가 만든 후기 요약을 저장하고, 비슷한 강아지끼리 같이 쓰는 표)

상품과 요약에 쓴 후기 묶음마다 한 줄입니다. 아래 값은 예시입니다.

| `product_id` | `source_review_ids` | `sample_count` | `pros` | 같이 쓰는 강아지 |
| --- | --- | --- | --- | --- |
| 1 (겨울 패딩) | 후기 1, 2, 3 | 3 | 따뜻해요 | 콩이, 보리 |
| 1 (겨울 패딩) | 후기 4, 5, 6, 7 | 4 | 가벼워요 | 초코 |

- "같이 쓰는 강아지"는 설명을 위한 것이고 DB 칸이 아닙니다. 이 표에는 `pet_id`를 넣지 않습니다. 화면에 보낼 때의 `petId`는 요청한 강아지의 번호입니다.
- **찾는 방법**: 비슷한 아이의 후기를 고른 뒤, 후기 번호와 수정 시각을 정렬해 `review_key`를 만듭니다. 같은 상품에 같은 키가 있으면 저장된 요약을 쓰고, 없으면 AI가 만들어 저장합니다.
- 후기가 추가, 수정, 삭제되면 키가 달라져 새 요약을 만듭니다. 쓰지 않는 옛 요약은 나중에 지웁니다.
- 여러 강아지가 같이 쓰므로 AI에게 콩이의 이름이나 몸무게를 넘기지 않고, 요약에도 적지 않습니다. 후기 내용만 요약합니다.
- 비슷한 아이가 3마리보다 적으면 AI를 부르지 않고 저장하지도 않습니다.
- **강아지 수 세기**: `pet_id`가 같은 후기는 여러 개여도 한 마리로 셉니다. `pet_id`가 없는 후기(모아 온 후기 등)는 후기 하나를 한 마리로 셉니다.

### 2주 개발 계획: 후기 데이터와 AI 사용량 (제안)

"비슷한 아이"의 몸무게 구간은 AI를 쓰기 전에 한 번만 정하고, 개발 기간에는 바꾸지 않습니다.

1. 후기를 먼저 모두 넣습니다. 요약한 뒤에 후기를 추가하면 다시 요약해야 합니다.
2. 구간마다 3마리 이상 모이는지 DB에서 세어 보고 구간을 확정합니다. AI는 쓰지 않습니다.
3. 상품 2\~3개만 요약해 보고 프롬프트를 다듬습니다.
4. 시연할 상품만 한 번에 요약해 저장합니다.
5. 시연 때는 저장된 요약을 보여 줍니다.

- **AI 호출 수**: 상품 수 × 상품마다 3마리 이상 모인 그룹 수. 예: 30개 × 4개 = 약 120번
- 화면을 개발하는 동안에는 AI를 부르지 않고 가짜 요약을 씁니다.
- 후기에는 몸무게를 숫자 그대로 저장합니다. 그래야 구간을 바꿔도 후기를 고치지 않습니다.
- 구간이나 프롬프트를 바꾸면 `review_summaries`를 비우고 4번을 다시 합니다.

> **후기 데이터를 모을 때 주의할 점**
>
> - **크롤링**: 사이트 약관, 저작권, 개인정보를 먼저 확인합니다. 저장소가 공개되어 있으므로 모은 후기를 GitHub에 올리지 않습니다.
> - **AI로 만든 후기**: 화면에 "예시 데이터"라고 표시합니다. 이 후기로는 요약이 실제로 정확한지 확인할 수 없습니다.
> - 어느 쪽이든 견종과 몸무게가 있어야 비슷한 아이를 찾을 수 있습니다.

## ✅ 미용·호텔 업체 이용 후기

상품 후기와 분리한다. 가상 미용실·호텔의 이용을 완료한 예약만 대상으로 하며 실제 업체와 동물병원은 제외한다. 사진과 업체 답글은 지원하지 않는다.

| 요청 | 대상과 응답 |
| --- | --- |
| `POST /api/reservations/{reservationId}/review` | 로그인한 예약자만 작성한다. 성공하면 201과 내 후기 한 건을 반환한다. |
| `GET /api/places/{placeId}/reviews` | 공개된 업체의 익명 후기와 평점 집계를 반환한다. |
| `GET /api/me/place-reviews` | 본인 후기를 최신순으로 반환한다. `serviceType`을 생략하면 전체, `grooming`은 미용, `hotel`은 호텔이다. |
| `GET /api/seller/places/{placeId}/reviews` | 본인 소유 업체만 조회할 수 있다. 비공개 업체도 포함하며 응답 형식은 공개 조회와 같다. |

- 작성 요청은 정수 `rating`(1~5)과 `content`(앞뒤 공백 제거 후 1~1,000자)만 받는다. `place_reviews.reservation_id`는 `reservations.id`를 참조하며 예약당 최대 한 건이다.
- 미인증은 401, 접근할 수 없는 예약·업체는 404, 상태가 `completed`가 아니거나 이미 작성했으면 409, 입력값 오류는 422를 반환한다.
- 공개·판매자 조회는 `page`(기본 1), `pageSize`(기본 10, 최대 100), `sort`(기본 최신순 `recent`, 높은순 `high`, 낮은순 `low`)를 받는다. 동점이면 작성 시각과 후기 ID 내림차순이다.
- 업체 응답은 `placeId`, `page`, `pageSize`, `averageRating`, `reviewCount`, `ratingDistribution`, `reviews`다. 전체 후기의 평균을 소수점 첫째 자리까지 반올림한다. 0건이면 평균은 null, 건수와 별점별 분포는 0이다.
- `serviceName`은 예약 당시 견적에 저장한 이름을 쓴다. 이름이 없는 기존 예약은 현재 서비스 이름을 쓴다.
- 익명 후기에는 `placeReviewId`, `serviceName`, `serviceType`, `rating`, `content`, `createdAt`만 포함한다. 작성 응답과 내 후기에서만 `reservationId`, `placeId`, `placeName`, `petName`을 추가한다. 내 후기 목록은 `reviewCount`와 `reviews`를 반환한다.
