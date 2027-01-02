# 상품 (담당: ljw0320)

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

## ✅ 정해진 것 (2026-12-26 dev)

아래 제안과 다르면 이쪽이 기준입니다.

- DB는 `backend/app/products/models.py`에 있습니다. 아래에서 "추가 (제안)"인 `rawMaterials`, `description`, `isStretchy`, `sizeMeasureType`의 칸은 이미 DB에 있습니다.
- 가격(`price`)은 필수입니다. 원 단위 정수이고 0 이상이며, `null`로 둘 수 없습니다.
- **잠정 기준(#242)** 일반 의류 시드의 사이즈별 필수 치수는 가슴둘레와 등길이입니다. 목둘레는 선택이며 미입력 시 `null`입니다. 판초는 가슴둘레를 생략할 수 있습니다. 가슴 단면은 입력할 때 한 번만 2배로 환산하고 DB에는 둘레(cm)를 저장합니다.
- "33\~36cm" 같은 치수 범위도 저장합니다. 작은 값은 `neck_min_cm`, `chest_min_cm`, `back_min_cm`에, 큰 값은 `neck_cm`, `chest_cm`, `back_cm`에 넣습니다. 숫자가 하나면 `_min_cm`은 `null`입니다. 아래 `sizes`와 예시 표에는 이 칸이 없습니다.
- 판매자센터 표(`backend/app/seller/models.py`)가 있습니다. 판매 상태, 고시정보, 배송정책은 `seller_product_configs`에 둡니다.

## ✅ 상품 조회 API (2026-12-26)

- `GET /api/products`는 `page`(1부터, 20개 고정), `q`(상품명·브랜드·태그 부분 검색),
  `category`(공통코드), `sort`(`latest` 기본, `priceAsc`, `priceDesc`)를 받습니다.
  `q`는 최대 100자, `category`는 최대 50자입니다. 초과하면 422를 반환합니다.
  공백으로 나눈 검색어 각각이 상품명·브랜드·개별 태그 중 하나에 포함되어야 합니다.
  응답은 `items`, 전체 검색 결과 수 `total`, `page`, `pageSize`입니다.
  목록 항목은 `productId`, `name`, `brand`, `category`, `price`, `imageUrl`, `isSoldOut`입니다.
- `GET /api/products/{productId}`는 목록 항목에 `sizes`(최소 치수 포함),
  `options`(활성 옵션의 추가금과 재고 포함), `ingredients`(원료명과 코드),
  `rawIngredients`, `rawMaterials`, `tags`, `description`, `isStretchy`, `sizeMeasureType`을 더합니다.
  판정·추천·후기는 별도로 조회합니다.
- `ingredients`는 원료 비교용 목록으로, 상품에 적힌 순서를 보장하지 않습니다.
  원료를 표기 순서대로 보여 줄 때는 `rawIngredients`를 사용합니다.
- 판매 중단 또는 심사 중인 상품은 목록에서 제외하고 상세에서는 404를 보냅니다.
  판매자 설정이 없으면 상품의 `isActive`를 따릅니다. 판매자 품절 지정 또는
  재고가 있는 활성 옵션이 없는 경우에도 상품은 표시하고 `isSoldOut`을 true로 보냅니다.

## ✅ 판매자의 상품 등록과 사이즈 확인 (2027-01-02)

- `POST /api/seller/products`는 상품 정보(`data`, JSON)와 대표 사진(`cover`) 1장, 상세 사진(`details`) 9장까지를 한 번에 저장합니다. `productId`는 화면이 만들고, 같은 번호로 다시 보내면 한 번만 등록합니다.
- 치수는 `"34"`나 `"28~32"`처럼 글자로 보내고 모르면 비웁니다. 옷 치수(`garment`)의 범위는 작은 값만 저장합니다.
- `sizeStatus`는 `reading`(AI가 읽을 차례를 기다림), `needs_check`(확인 필요), `by_hand`(직접 적어야 함), `saved`(저장됨)입니다. 옷이 아니면 null입니다.
- `GET /api/seller/products/choices`는 등록 화면에서 고를 카테고리(`categories`: `code`, `name`, `features`), 신발일 때의 특징(`shoeFeatures`), 함께 고를 수 없는 특징(`conflicts`)을 보냅니다. 이름은 공통코드에서 읽습니다.
- 특징은 `tags`에 영문 코드로 보냅니다. 그 카테고리에서 고를 수 없는 특징이나 함께 고를 수 없는 조합은 422로 거절합니다. 카테고리마다 고를 수 있는 특징은 `backend/app/seller/product_features.py`에 있습니다. 옷은 `isStretchy`(모르면 null)도 보냅니다.
- 임시저장은 쓰던 글자만 그 브라우저에 회원별로 남깁니다. 서버에는 저장하지 않으며 사진은 남지 않습니다.
- `GET`·`PUT /api/seller/products/{productId}/sizes`로 사진을 보며 확인하거나 직접 적습니다. 저장하면 `product_sizes`, `product_options.size_id`, `products.size_measure_type`, 확인 기록의 `modified`가 함께 바뀝니다. 확인 기록의 `approved`는 AI가 저절로 저장했다는 뜻이라, `size_checks --undo`는 판매자가 저장한 값을 지우지 않습니다. 거절한 기록(`rejected`)은 바꾸지 않습니다. 하나라도 실패하면 모두 저장하지 않습니다.
- 무엇을 잰 치수인지 모르면 `size_measure_type`은 null이고, 사이즈 추천은 `unknown`입니다.
- 신발은 `isShoes: true`로 등록하고 `products.tags`에 `shoes`를 넣습니다. 치수는 목·가슴·등 대신 `footLength`(발길이), `footWidth`(발볼)를 받고 `product_size_fit_conditions`에 `foot_length_cm`, `foot_width_cm`로 저장합니다. 숫자가 하나면 `min_value`와 `max_value`에 같은 값을, 범위면 작은 값은 `min_value`, 큰 값은 `max_value`에 넣고 양쪽 경계를 모두 포함합니다. `garment`의 범위는 옷 치수처럼 작은 값 하나로 봅니다.
- 신발은 AI가 읽은 사이즈를 쓰지 않아 `sizeStatus`가 `by_hand`나 `saved`입니다. 강아지 프로필에 발 치수가 없어서 사이즈 판정은 지금처럼 보호자가 직접 재는 안내입니다.
- 이미 저장된 사이즈도 같은 `PUT`으로 고칩니다. 안 고친 칸과 사이즈 번호는 그대로 두고, AI가 저절로 저장한 값도 고칠 수 있습니다. 사이즈를 고쳐도 이미 만든 3D 옷은 바뀌지 않습니다. (2027-01-02, #243)
- 판매자가 직접 적을 때는 꼭 적어야 하는 치수가 없습니다. 하나만 적어도 저장하고, 가슴이나 등길이가 비어 있으면 화면에서 알려 주기만 합니다. (2027-01-02, #243)
- 가슴을 펼쳐서 잰 단면으로 적으면 화면이 보내기 전에 한 번만 2배로 바꿉니다. API와 DB는 언제나 가슴둘레(cm)입니다. 저장된 값이나 AI가 읽은 값을 불러온 뒤 단면을 고르면 안 고친 둘레는 반으로 보여 주어(34 → 17) 다시 저장해도 2배가 되지 않습니다. 판초는 가슴을 비워 보내고, 판초인지는 저장하지 않습니다.
- `PUT /api/seller/products/{productId}/sale-status`로 판매를 시작하거나(`on_sale`) 품절로 둡니다(`sold_out`). 재고가 남아도 품절로 둘 수 있습니다.
- `PUT /api/seller/products/{productId}/options/{optionId}/stock`에 `stock`(새 재고)과 `seenStock`(화면에서 본 재고)을 보냅니다. 그사이 주문으로 재고가 바뀌었으면 저장하지 않고 409를 보냅니다.
- 치수 보정 제안은 `seller_ai_inspections`에 `fit_correction`으로 남깁니다. 같은 사이즈를 3마리 이상이 "작았어요"나 "컸어요"라고 하면 판매자가 홈이나 수정 제안 화면을 열 때 만듭니다. 마리 수는 후기 요약과 같은 방법으로 셉니다. 후기로는 새 숫자를 알 수 없어 `proposed_value`는 비우고 `target_field`는 `product_sizes`로 둡니다. (2027-01-02, #159)
- `GET /api/seller/corrections`로 제안을 보고 `PUT /api/seller/corrections/{correctionId}`에 `{ "row": 치수 }`를 보내 바꿉니다. `row`가 null이면 그대로 둡니다. 제안대로면 `approved`, 고쳤으면 `modified`, 그대로 뒀으면 `rejected`입니다. 판매자가 누르기 전에는 치수를 바꾸지 않고, 처리한 사이즈는 그 뒤에 쓴 후기만 다시 셉니다.

## ✅ 상품의 3D 옷 (2026-12-27)

- `GET /api/products/{productId}/clothes`는 `status`와 색상별 `clothes`를 보냅니다.
  `status`는 `none`(아직 시작 안 함), `processing`(만드는 중), `ready`(완성), `failed`(실패)입니다.
  다시 만드는 중이거나 실패했어도 전에 만든 옷이 있으면 `clothes`에 함께 보냅니다.
- `clothes`의 한 줄은 `color`(색 이름), `hex`(색상 버튼 색), `item`, `textureUrl`(무늬 그림)입니다.
  `item`은 프론트의 `ClothItem`(`frontend/src/components/dog-3d/clothItem.ts`)과 같은 모양이고, 백엔드는 내용을 고치지 않습니다.
- 카테고리가 `clothes`이고 사이즈가 있는 상품이 DB에 들어오면 저절로 만듭니다. 상세 사진은 `description`의 `image`에서 읽습니다.
  켜는 방법과 실패한 이유는 `tools/dog-clothes/README.md`에 있습니다.
- 다른 화면에 "입혀보기"를 달 때는 `/pet-agent?wear=<productId>`로 보냅니다. 내 옷장이 열리고 강아지가 그 옷을 입습니다.
- 입은 모습을 보여 주는 데만 씁니다. 사이즈가 맞는지는 이 자료로 판정하지 않습니다.
- 대표 사진과 상세 사진은 `IMAGE_BASE_URL`에 객체 키를 붙여 `imageUrl`로 보냅니다.
  주소를 비워 두면 사이트 루트 기준 경로를 반환합니다.
  상세 사진의 `s3_key`가 없거나 빈 값이거나 문자열이 아니면 해당 사진만 제외합니다.

## ✅ 프론트 연동

- 초기 상품 18개와 신규 상품 모두 `productId`는 UUID입니다. 기존 ID 변환 함수 없이 각 기능에서 교체합니다.
- S3 연동 전에는 초기 상품 UUID로 로컬 대표 이미지를 찾습니다.
- 상품 목록은 API 정렬 순서를 유지합니다. 다른 화면의 추천 로직은 유지합니다.

## 상품 정보

상품 자체의 정보만 담습니다. 강아지마다 달라지는 사이즈 판정, 구매 여부, 후기 요약은 상품에 넣지 않고 아래의 각 결과로 따로 받습니다.

| 필드 | 값 | 바뀌는 점 |
| --- | --- | --- |
| `productId`, `name`, `brand`, `imageUrl` | string | 간식 판정의 `id`를 `productId`로. 실제 값은 UUID |
| `category` | [팀 결정](decisions.md) 3번 | 공통코드 |
| `price` | number (필수) | 상품 목록에서는 `price`가 글자, `unitPrice`가 숫자 |
| `sizes` | 사이즈마다 `sizeLabel`, `neckCm`, `chestCm`, `backCm`, `sleeveCm`, `widthCm`. 모르면 null | 사이즈 이름을 `sizeLabel`로 통일. `products`에 칸을 만들지 않고 `product_sizes` 표에 저장. 사이즈가 없는 상품은 빈 목록 `[]` |
| `rawIngredients` | string 또는 null | 상품에 적힌 글자 그대로. 원료를 하나씩 나눈 결과는 `product_ingredients` 표에 저장 |
| `rawMaterials` | string 또는 null. 예: "겉감: 폴리에스터 95%, 스판덱스 5%" | 추가 (제안). 옷 재질을 상품에 적힌 글자 그대로. 사료·간식은 null |
| `tags` | `string[]` | ✅ [상품 태그 영문 코드](product-tags.md) 배열입니다. 없으면 []입니다. |
| `description` | 블록 배열. 글과 사진을 보여 줄 순서대로 담는다<br>· 글: `{ type: "text", text }`<br>· 사진: `{ type: "image", imageUrl }` | 추가 (제안). DB에는 `JSONB`로 저장하고, 사진 블록에는 `imageUrl` 대신 `s3_key`를 넣는다. 프론트에 블록 종류별로 그려 주는 컴포넌트가 필요하다 |
| `isStretchy` | boolean 또는 null. 늘어나는 옷이면 true, 모르거나 옷이 아니면 null | 추가 (제안). 사이즈 여유 기준을 고를 때 쓴다 |
| `sizeMeasureType` | garment(옷 치수) / body(권장 몸 치수) / null. 어느 쪽인지 모르거나 사이즈표가 없으면 null | 추가 (제안). null이면 사이즈 판정은 unknown |
| `isActive` | boolean. 판매 중이면 true | 추가. 판매를 멈춘 상품은 지우지 않고 false로 바꾼다 |

### ✅ 상품 특징 저장 기준

[상품 태그 대응표](product-tags.md)에 판매자센터 태그 4종을 포함한 등록 기준과 취향 비교 규칙을 정리했습니다. ❓ 38~54번 17종은 목록 확인 중입니다. 상품 태그는 영문 코드로 저장하고 한글로 표시·검색합니다. 프로필 취향은 한글로 유지합니다.

재질이 같아도 소리나 무게는 다를 수 있습니다. 재질은 `rawMaterials`에 기록하고, 확인된 특징만 `tags`에 넣습니다. 아래는 전환 후 예시입니다.

| 상품 | `rawMaterials` (재질) | `tags` (특징) |
| --- | --- | --- |
| 바람막이 | 폴리에스터 100% | `["rustling", "lightweight"]` |
| 특징 미확인 플리스 | 폴리에스터 100% | `[]` |

태그가 없다고 그 특징이 없다는 뜻은 아닙니다. 신축성은 기존 `isStretchy`를 사용합니다. 보온성은 방한에 통합하며 두께와 올인원 여부는 별도 컬럼을 추가하지 않고 태그로 기록합니다.

**❓ 제안** — 팀이 초기 태그를 입력하고, 이후 AI가 상품 설명·재질·후기에서 찾은 특징을 제안하면 판매자가 확인합니다. 비선호 특징이 있는 상품을 제외할지 순위만 낮출지는 [팀 결정](decisions.md)에서 별도로 정합니다.

### product\_ingredients 표 (원료 원문을 하나씩 나눠 알레르기와 비교하는 표)

원료 하나를 한 줄로 넣습니다. 아래는 원문이 "연어, 치킨, 가금류"인 간식의 예시입니다.

| `id` | `product_id` | `ingredient_code` | `raw_name` |
| --- | --- | --- | --- |
| 1 | 1 (연어 간식) | `salmon` | 연어 |
| 2 | 1 (연어 간식) | `chicken` | 치킨 |
| 3 | 1 (연어 간식) | null | 가금류 |

- `ingredient_code`는 공통코드 `INGREDIENT` 값입니다. `pet_allergies`의 코드와 같으면 그 상품을 추천에서 뺍니다.
- 어떤 원료인지 모르면 코드를 null로 두고, 판정은 `unknown`입니다. 먹는 상품인데 줄이 하나도 없어도 `unknown`입니다.
- 원문(`raw_ingredients`)을 고치면 이 표의 줄도 함께 다시 만듭니다.
- `READ_LABELS_PER_DAY`를 켜면 새 상품의 원료를 저절로 채웁니다. 원문이 비어 있으면 AI가 사진을 두 번 읽어 같을 때만 저장하고, 아니면 비워 둔 채 `seller_ai_inspections`에 `ai_extract` / `raw_ingredients` / `pending`으로 남깁니다.
- `READ_SIZES_PER_DAY`를 켜면 새 옷의 `product_sizes`를 저절로 채웁니다. AI가 사진에서 사이즈표를 찾아 두 번 읽고, 같을 때만 저장하고 옵션과 잇습니다. 아니면 비워 둔 채 `ai_extract` / `product_sizes` / `pending`으로 남깁니다. 옷을 쟀다는 글이 사진에 없으면 `size_measure_type`은 null이고, 사이즈 추천에는 쓰지 않습니다.

### ingredient\_aliases 표 (같은 원료의 여러 이름을 코드 하나로 모으는 표)

이름 하나를 한 줄로 넣습니다. 상품에 적힌 이름을 여기서 찾아 `product_ingredients`의 `ingredient_code`를 채웁니다.

| `alias` | `ingredient_code` |
| --- | --- |
| 닭고기 | `chicken` |
| 치킨 | `chicken` |
| 계육 | `chicken` |
| 소고기 | `beef` |
| 우육 | `beef` |

- 같은 `alias`는 한 번만 넣습니다. "가금류"처럼 애매한 이름은 넣지 않습니다.
- 이름이 정확히 같을 때만 연결합니다. 글자가 들어 있는지만 보면 "채소"를 소고기로 잘못 읽습니다.
- 저장할 때와 찾을 때 모두 같은 방법으로 정리합니다: 유니코드 NFC, 비율(30%)과 모든 공백 제거, 영어 소문자. 예: "닭 고기" → "닭고기", "Chicken 30%" → "chicken"
- AI가 찾은 이름은 사람이 확인한 뒤 넣습니다.
- 처음 넣을 값은 지금 간식 판정 코드(`ingredients.ts`)에 있는 이름 목록을 옮겨 씁니다.

### 상품과 강아지 알레르기의 연결

```txt
products ─ product_ingredients ─ 원료 코드(common_codes) ─ pet_allergies ─ pets
연어 간식         chicken       =       닭        =       chicken       콩이
```

- 상품 하나에 원료가 여러 개, 원료 하나도 여러 상품에 들어갑니다(다대다). 그래서 가운데에 `product_ingredients`를 둡니다.
- 강아지와 알레르기도 같은 관계라 `pet_allergies`를 둡니다.
- 두 표의 `ingredient_code`가 같으면 알레르기 원료가 든 상품입니다.

### product\_sizes 표 (위 표의 `sizes`를 DB에 저장하는 표)

사이즈 하나를 한 줄로 넣습니다. 아래 숫자는 예시입니다.

| `id` | `product_id` | `size_label` | `neck_cm` | `chest_cm` | `back_cm` | `sleeve_cm` | `width_cm` | `sort_order` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1 (겨울 패딩) | S | 28 | 40 | 25 | null | null | 1 |
| 2 | 1 (겨울 패딩) | M | 32 | 46 | 30 | null | null | 2 |
| 3 | 2 (니트) | S | 27 | 38 | null | 8 | null | 1 |

- `products`에는 `sizes` 칸을 만들지 않습니다. 백엔드가 이 표의 줄을 모아 `sizes`로 화면에 보냅니다.
- 모르는 치수는 `null`로 둡니다. 간식처럼 사이즈가 없는 상품은 줄을 넣지 않습니다.
- 한 상품에 같은 `size_label`은 한 번만 넣을 수 있습니다. 화면에는 `sort_order` 순서로 보여 줍니다.
- `sleeve_cm`(소매 길이)과 `width_cm`(판초 가로 폭)은 옷 입혀 보기에만 쓰고, 사이즈 판정에는 쓰지 않습니다.
- 실제 `id`는 UUID입니다. 예시에는 `created_at`, `updated_at`을 뺐습니다.

### product\_options 표 (살 때 고르는 옵션과 재고를 저장하는 표)

옵션 하나를 한 줄로 넣습니다. 아래 값은 예시입니다.

| `id` | `product_id` | `size_id` | `name` | `extra_price` | `stock` | `is_active` | `sort_order` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1 (겨울 패딩) | 2 (M) | 베이지 / M | 0 | 3 | true | 1 |
| 2 | 1 (겨울 패딩) | 2 (M) | 검정 / M | 0 | 0 (품절) | true | 2 |
| 3 | 3 (연어 간식) | null | 20g | 0 | 10 | true | 1 |

- `size_id`는 위 `product_sizes`의 `id`입니다. 색이 달라도 M의 치수는 한 번만 저장합니다. 치수가 없는 상품은 null입니다.
- `size_id`가 같은 상품의 사이즈인지는 DB가 검사하지 않습니다. 저장하기 전에 백엔드가 확인합니다. 주문한 상품의 `option_id`도 같습니다.
- 파는 가격은 상품의 `price` + `extra_price`입니다.
- 옵션이 없는 상품도 "단일 상품" 한 줄을 넣습니다. 판매를 끝낸 옵션은 지우지 않고 `is_active`를 false로 바꿉니다.
- 상품설명을 어떻게 올리는지 고민 필요 → 사진으로(이면 몇개?) ? 글로?

  **1. 블록 배열 (`JSONB`)**

  *(추천)*

  글·이미지 조각을 순서대로 배열에 저장

  - 이미지에 `s3_key`만 넣기 딱 좋음
  - 해킹 코드(스크립트 삽입) 위험이 적음
  - 나중에 AI가 텍스트·이미지 블록만 골라 읽기 쉬움

  프론트에서 블록 종류별로 그려주는 컴포넌트가 필요함
