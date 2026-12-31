# 모두 지킬 것

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

## ✅ 정해진 것 (2026-12-26 dev)

아래 제안과 다르면 이쪽이 기준입니다.

- 코드 목록의 기준은 `backend/app/codes/seed.py`입니다. 카테고리 8개는 아래 표와 같고, 원료는 39개(닭, 소, 연어, 오리, 우유, 고구마, 밀, 칠면조, 돼지, 양, 참치, 계란, 옥수수, 쌀, 대두, 감자, 완두콩, 당근, 단호박, 타피오카, 로즈마리, 식물성 글리세린, 보리, 기장, 바나나, 사과, 블루베리, 양배추, 브로콜리, 시금치, 연근, 인삼, 아마씨, 명태, 초록입홍합, 사슴, 밀웜, 효모, 첨가물·영양 성분)입니다.
- 견종 코드(`BREED`)와 후기 답 코드(`REVIEW_SIZE` 등)도 `seed.py`에 있습니다.
- `code`는 다른 표에 저장되므로 한 번 정하면 바꾸지 않습니다.
- 사진 파일은 `backend/app/core/storage.py`로만 저장하고 지웁니다.
- 사진 주소(`imageUrl`)는 사진 종류에 따라 다르게 만듭니다.
  - 상품 사진: 공개입니다. 언제나 열리는 주소를 `IMAGE_BASE_URL`과 `s3_key`로 만듭니다.
  - 강아지 사진: 비공개입니다. 15분 동안만 열리는 주소를 `storage.image_url`로 만듭니다. 화면은 이 주소를 저장해 두지 않고 다시 조회해서 받습니다.
  - 후기 사진: ❓ **미정**. 공개로 할지 비공개로 할지 아직 정하지 않았습니다.
- `s3_key`의 파일 이름은 서버가 새로 만듭니다. 예: `pets/<petId>/<새 UUID>.jpg`
- 필드 이름을 camelCase로 쓰는 것, `s3_key`를 백엔드가 `imageUrl`로 바꿔 보내는 것, id가 UUID인 것은 `AGENTS.md`와 `backend/AGENTS.md`에 있는 규칙입니다.

## 형식

| 항목 | 규칙 | 예 |
| --- | --- | --- |
| 필드 이름 | 영어 camelCase, 단위를 이름에 적는다 | `weightKg`, `chestCm` |
| 모르는 값 | 기본은 `null`. 성별처럼 선택지에 `unknown`이 있으면 `unknown`. 0이나 빈 글자로 쓰지 않는다 | `chestCm: null` |
| 빈 목록 `[]` | "확인했는데 없음". 확인하지 못했으면 `null` |  |
| 판정의 모름 | `unknown`. 절대 맞음이나 안전으로 바꾸지 않는다 |  |
| 가격 | 원 단위 숫자. "39,000원"은 화면에서 만든다 | `price: 39000` |
| 날짜 / 시각 | `YYYY-MM-DD` / 시간대가 있는 ISO 8601 | `2026-12-25` |
| 번호(id) | 글자(string). 내용을 보고 뜻을 추측하지 않는다 | `productId`, `petId` |
| 사진 | S3에 올리고 DB에는 `s3_key`만 저장한다. 화면에는 백엔드가 만든 `imageUrl`을 보낸다 | 아래 "사진 저장 예시" |

DB의 id는 UUID입니다. 지금 프론트의 `prod-dogi-mustang` 같은 번호는 상품 API가 생기면 바뀌므로 코드에 직접 적어 두지 않습니다.

### 사진 저장 예시

| 사진 | DB에 저장 (`s3_key`) | 화면에 보냄 (`imageUrl`) |
| --- | --- | --- |
| 강아지 | `pets/abc123/front.jpg` | `https://(사진 서버 주소)/pets/abc123/front.jpg` |
| 상품 | `products/def456/main.png` | `https://(사진 서버 주소)/products/def456/main.png` |

- `s3_key`는 S3 안에서 파일이 놓인 위치입니다. `https://`로 시작하는 전체 주소는 DB에 저장하지 않습니다.
- `s3_key`를 `imageUrl`로 바꾸는 일은 백엔드 함수 하나가 맡습니다. 주소가 바뀌면 그 함수만 고칩니다.

### common\_codes 표 (공통코드 목록)

코드값 하나를 한 줄로 넣습니다. 다른 표에는 `code`만 저장하고, 한글 이름은 화면에 보여 줄 때만 씁니다.

| `group_code` | `code` | `name` | `sort_order` |
| --- | --- | --- | --- |
| `CATEGORY` | `food` | 사료 | 1 |
| `CATEGORY` | `snack` | 간식 | 2 |
| `CATEGORY` | `health` | 영양제·건강 | 3 |
| `CATEGORY` | `clothes` | 의류·패션 | 4 |
| `CATEGORY` | `outdoor` | 산책·외출 | 5 |
| `CATEGORY` | `hygiene` | 위생·배변·목욕 | 6 |
| `CATEGORY` | `living` | 리빙·식기 | 7 |
| `CATEGORY` | `toy` | 장난감·훈련 | 8 |
| `INGREDIENT` | `chicken` | 닭 | 1 |
| `INGREDIENT` | `beef` | 소 | 2 |
| `INGREDIENT` | `salmon` | 연어 | 3 |

- ✅ 상품 특징과 품목 태그는 `PRODUCT_TAG` 그룹으로 관리합니다. [영문 코드 대응표](product-tags.md)에는 판매자센터 태그 4종이 포함됩니다. ❓ 38~54번 17종은 목록 확인 중입니다.
- 원료는 예시로 3개만 적었습니다. 전체 목록은 `seed.py`에 있습니다.
- `fit`, `unknown` 같은 판정 값과 성별, 중성화는 여기에 넣지 않고 코드에 정해 둡니다.
- 예외: 후기에서 보호자가 고르는 답(`REVIEW_SIZE` 등)과 AI가 후기 글에서 뽑는 속성(`REVIEW_SHRINK` 등)은 화면 문구가 필요해 공통코드에 넣습니다. 사이즈 답의 가운데 값은 사이즈 판정의 `fit`, 사진 방향의 `right`와 겹치지 않게 `just_right`로 씁니다.
