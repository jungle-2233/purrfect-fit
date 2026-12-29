# 사이즈 판정과 간식 판정 (담당: silverzzo)

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

## ✅ 정해진 것 (2026-12-26 dev)

아래 제안과 다르면 이쪽이 기준입니다.

- 판정 결과는 DB에 저장하지 않고 계산합니다(`backend/AGENTS.md`).
- 사이즈 판정의 기준과 API는 아래 "사이즈 판정"대로 합니다. 코드는 `backend/app/size_verdicts/`에 있습니다.
- 간식 판정의 기준과 API는 아래 "간식 판정"대로 합니다. 코드는 `backend/app/snack_verdicts/`에 있습니다.

## ⚠️ 아직 맞지 않는 코드 (2026-12-26 dev)

따라 하지 않습니다. 이 코드를 고치는 것도 먼저 확인받습니다.

- 입혀 보기의 사이즈 고르기(`frontend/src/features/pet-agent/clothFit.ts`)는 여유 0\~5cm만 보고 "애매"가 없습니다. 판정 API에 연결할 때 지웁니다.

## ❓ 특히 확인할 것

- 권장 몸 치수(`body`)로 적힌 상품을 판정하는 방법은 정하지 않았습니다. 정할 때까지 `unknown`입니다.

## ✅ 사이즈 판정

### 여유 기준

**착용 후기로 확인하기 전인 임시 기준입니다.** 아래 자료는 옷을 만들 때의 여유이고, 강아지에게 입혀 확인한 숫자나 업계 표준이 아닙니다. 착용 후기가 모이거나 상품에 두께 정보가 들어오면 다시 정합니다. 고칠 때는 `backend/app/size_verdicts/service.py`의 숫자도 함께 바꿉니다.

여유는 옷 치수에서 강아지 치수를 뺀 값입니다. 사이즈표의 숫자가 옷을 잰 치수일 때만 쓰고, 권장 몸 치수에는 쓰지 않습니다. `sizeMeasureType`이 `body`이거나 `null`이면 `unknown`입니다.

| 판정 | 가슴: 안 늘어나는 옷 (패딩, 무스탕 등) | 가슴: 늘어나는 옷 (니트, 티셔츠 등) | 목 | 등 |
| --- | --- | --- | --- | --- |
| 맞음 `fit` | 2\~7.5cm | 0\~5cm | 0\~5cm | 0\~5cm |
| 애매 `ambiguous` | 0\~2cm 미만, 7.5cm 초과\~10cm | -2\~0cm 미만, 5cm 초과\~7cm | 5cm 초과 | -2\~0cm 미만, 5cm 초과 |
| 안 맞음 `unfit` | 0cm 미만, 10cm 초과 | -2cm 미만, 7cm 초과 | 0cm 미만 | -2cm 미만 |

- 한 부위라도 `unfit`이면 다른 부위의 치수를 몰라도 `unfit`입니다. `unfit`이 없고 모르는 치수가 있으면 `unknown`입니다. 모두 알면 가장 나쁜 판정을 따릅니다.
- `isStretchy`가 `null`이면 안 늘어나는 옷 기준을 씁니다.
- "28\~32cm"처럼 범위로 적힌 치수는 몸이 범위 안이면 여유 0cm이고 `fit`입니다. 몸이 28cm보다 작으면 28cm, 32cm보다 크면 32cm와 비교합니다. 조여서 맞출 수 있으므로 여유가 적다는 이유로 `ambiguous`가 되지는 않습니다. 몸이 범위보다 커서 옷이 작으면 위 표를 그대로 따릅니다. 예: 등 28\~32cm인 옷에 몸이 33cm면 1cm 짧아 `ambiguous`입니다.
- 근거: 펫프렌즈 상품 사이즈표의 안내(오차 1\~3cm, 패딩은 2\~3cm 여유 권장, 신축성이 없거나 두꺼울수록 여유 있게)와 해외 강아지 스웨터 도안([여유 2.5\~5cm](https://www.ravelry.com/patterns/library/playtime-dog-sweater), [2.5cm 작은 것부터 5cm 큰 것까지](https://www.ravelry.com/patterns/library/ursa-canis))입니다.
- 안 늘어나는 옷의 가슴: `fit`의 끝 7.5cm는 겨울 패딩 권장 여유의 최댓값, `ambiguous`의 끝 10cm는 대형견 권장 여유의 최댓값입니다.
  - 겨울 패딩 5.5\~7.5cm: [TooHooPet](https://toohoopet.com/guides/how-to-measure-a-dog-for-clothes) (제조사)
  - 재킷 약 5cm, 오차 ±2.5cm: [PT Outerwear](https://ptoutwear.com/dog-jacket-sizing-by-breed-group/) (제조사)
  - 직물 옷 소형 4\~5cm, 중형 6\~7cm, 대형 8\~10cm: [Milla Milla](https://millamilla.net/pages/size) (옷본 판매점)
  - 상품에 두께 정보가 없어 두께로 나누지 않습니다. 그래서 얇은 옷은 조금 헐렁해도 `fit`이 될 수 있습니다. 두께를 받게 되면 얇은 옷의 기준만 따로 좁히고, 두께를 모르는 옷은 이 기준을 씁니다.
- 늘어나는 옷의 가슴 7cm, -2cm와 목·등 기준도 임시 값입니다.
  - 목·등이 많이 남아도 `ambiguous`인 이유: 못 입는 기준을 알려 주는 자료가 없습니다. 베일리펫 스노우팝 모델 4마리 중 3마리는 목이 11\~14cm 남는 사이즈를 입었습니다.
  - 등이 2cm까지 짧아도 `ambiguous`인 이유: 사이즈표에 적힌 오차가 1\~3cm이고, 제조사 한 곳([PT Outerwear](https://ptoutwear.com/dog-jacket-sizing-by-breed-group/))의 등길이 제작 오차가 약 1.3cm라서 그 사이로 잡았습니다.
  - 목이 0cm 미만이면 `unfit`인 이유: 목은 조이면 위험합니다.

### 상품 전체 판정

- 맞는 사이즈가 하나라도 있으면 `fit`입니다. 없으면 `ambiguous`, `unknown`, `unfit` 순서로 있는 것을 씁니다. 모르는 사이즈가 맞을 수도 있어 `unfit`보다 `unknown`이 먼저입니다.
- 맞는 사이즈가 여러 개면 가장 작은 것을 추천합니다. `fit`인 사이즈가 없으면 추천하지 않습니다.
- 추천은 재고를 보지 않습니다. 품절인 사이즈도 맞으면 그대로 추천합니다. 재고에 따라 추천이 바뀌면 판정을 믿기 어렵기 때문입니다.
- `closestSizeId`는 전체 판정이 `ambiguous`나 `unfit`일 때만 있습니다. 전체 판정과 같은 판정을 받은 사이즈 중 `fit` 기준에서 가장 적게 벗어난 것이고, 똑같으면 작은 사이즈입니다. 사이즈마다 가장 많이 벗어난 부위로 비교합니다.

### ✅ 가슴둘레를 모를 때의 예상 사이즈 (2026-12-29 결정)

몸무게는 꼭 받지만 치수는 선택이라서, 가슴둘레가 없는 아이에게는 예상 사이즈를 알려 줍니다. **판정이 아닙니다.** `verdict`는 `unknown`, `recommendedSizeId`는 `null` 그대로이고 `estimate`에만 담습니다. 그래서 추천 상품을 고르거나 장바구니에 자동으로 담을 때는 쓰지 않습니다.

위에서부터 차례로 확인합니다.

| 순서 | `basis` | 언제 | 화면 문구 |
| --- | --- | --- | --- |
| 1 | `reviews` | 몸무게(견종도 같은 아이가 3마리 이상이면 견종까지)가 비슷하고 사이즈를 아는 아이가 3마리 이상이고, 절반 넘게 같은 사이즈를 골랐다. 고른 아이의 절반 이상이 작거나 컸다고 답했으면 쓰지 않는다 | "몸무게가 비슷한 아이 5마리 중 4마리가 고른 사이즈예요" |
| 2 | `weight` | 옷을 잰 치수(`garment`)가 있고, 어림한 가슴둘레에 맞는 사이즈가 한두 개다 | "몸무게로 어림한 예상 사이즈예요" |
| 3 | `estimate`가 `null` | 그 밖의 경우. 사이즈가 세 개 이상에 걸치거나, 몸무게를 모르거나, 옷을 잰 치수인지 모른다 | 지금처럼 이유를 알려 준다 |

- 가슴둘레(cm) = 26 × 몸무게(kg)의 세제곱근입니다. 체형 차이가 있어 24, 26, 28로 세 번 계산하고, 저마다 맞는 가장 작은 사이즈를 모읍니다. 두 개면 "M\~L"처럼 둘 다 보여 줍니다.
- **임시 숫자입니다.** 하네스 판매표의 몸무게·가슴둘레 구간([Zooplus](https://www.zooplus.com/shop/dogs/dog_collars_dog_leads/harnesses/juliusk9/566173), [Galaxus](https://www.galaxus.de/en/s15/product/julius-k9-idc-power-harness-size-chest-measurement-0-dog-dog-sport-collar-leashes-9020716): 2\~5kg 33\~45cm, 4\~7kg 40\~53cm, 7\~15kg 49\~67cm, 14\~25kg 58\~76cm)에서 계산하면 24.1\~27.7이고 평균이 26입니다. 실제로 잰 강아지로 확인한 숫자가 아닙니다. 치수를 넣은 아이가 모이면 다시 정합니다.
- 아는 목이나 등이 안 맞는 사이즈는 뺍니다.
- 화면에는 "추천"이나 "맞아요"라고 쓰지 않고, "예상 사이즈"와 근거, "가슴둘레를 재면 더 정확해요"를 함께 보여 줍니다. 예시 후기가 섞였으면 그것도 밝힙니다.
- 치수로 추천할 때도 "콩이 치수로 추천한 사이즈예요"처럼 근거를 밝힙니다.

### 화면에서 지킬 것

- 여유가 몇 cm인지 함께 보여 줍니다. 얇은 옷은 조금 헐렁해도 `fit`이 될 수 있습니다.
- `ambiguous`는 이유를 함께 보여 줍니다. 예: "목이 11cm 남아요", "등이 1cm 짧아요"
- 상품에 치수가 없어 `unknown`이면 부위별 결과와 확인할 것을 함께 보여 줍니다. 예: "가슴·등은 맞아요. 목둘레는 상품에 적혀 있지 않아서, 사기 전에 판매자에게 확인해 주세요."
- `closestSizeId`는 추천이 아닙니다. "추천"이라고 표시하지 않고, 왜 맞지 않는지 이유와 함께 보여 줍니다.
- 추천 사이즈가 품절이면 꼭 표시합니다. 재고는 상품 API에서 받습니다.
- 추천 사이즈가 품절일 때 다른 사이즈는 `fit`일 때만 권합니다.
- "S가 가장 잘 맞아요"라고 쓰지 않습니다. 작은 쪽을 추천하는 것일 뿐, 더 잘 맞는다는 근거는 없습니다.

### 판정 API

`GET /api/pets/{petId}/size-verdicts/{productId}` (로그인 필요, 내 강아지만)

```json
{
  "verdict": "fit",
  "recommendedSizeId": "사이즈 UUID 또는 null",
  "closestSizeId": null,
  "sizes": [
    {
      "sizeId": "사이즈 UUID",
      "sizeLabel": "M",
      "verdict": "fit",
      "neck": { "verdict": "fit", "slackCm": 2 },
      "chest": { "verdict": "fit", "slackCm": 3 },
      "back": { "verdict": "fit", "slackCm": 2 }
    }
  ],
  "estimate": null
}
```

- `estimate`는 위 "예상 사이즈"입니다. 예: `{ "basis": "reviews", "sizeIds": ["사이즈 UUID"], "stage": "weight", "dogCount": 5, "sizeDogCount": 4, "smallDogCount": 1, "largeDogCount": 0, "hasExample": false }`. `basis`가 `weight`면 `stage`는 `null`, 마리 수는 0입니다.
- `slackCm`은 여유(cm)입니다. 음수면 옷이 작고, 비교할 수 없으면 `null`입니다.

## ✅ 간식 판정

DB에 저장하지 않고, 필요할 때마다 `pet_allergies`와 `product_ingredients`를 비교합니다. 먹는 상품(`food`, `snack`, `health`)만 판정합니다. 위에서부터 차례로 확인합니다.

| 순서 | 상황 | 판정 | `reason` |
| --- | --- | --- | --- |
| 1 | 강아지의 알레르기가 "없음"이다. 원료를 몰라도 같다 | `safe` | `null` |
| 2 | 같은 원료 코드가 있거나, 적힌 이름이 정확히 같다 | `has` (추천에서 제외) | `null` |
| 3 | 강아지의 알레르기를 아직 모른다 | `unknown` (확인 필요) | `pet_allergy_unknown` |
| 4 | 상품에 읽은 원료가 하나도 없다 | `unknown` | `no_ingredients` |
| 5 | 원료 코드가 없는 알레르기가 있다 | `unknown` | `unlisted_allergy` |
| 6 | 원료 코드가 없는 원료가 있다. 예: "가금류", "닭새우" | `unknown` | `unread_ingredient` |
| 7 | 닭 알레르기인데 계란이 들어 있다 | `unknown` | `egg_with_chicken` |
| 8 | 모두 확인했고 겹치는 것이 없다 | `safe` | `null` |

- 2번이 3\~7번보다 먼저입니다. 다른 원료를 몰라도 알레르기 원료가 있으면 `has`입니다.
- 원료 코드가 없는 알레르기도 상품에 적힌 원료와 이름이 정확히 같으면 `has`입니다.
  - 예: 알레르기 "산양유", 원료 "산양유 50%" → `has`
  - 비율과 띄어쓰기를 빼고 비교합니다. 글자 일부만 겹치는 것은 같은 원료로 보지 않습니다. 닭새우는 닭이 아닙니다.
  - 이름이 다르면 `unknown`입니다. `safe`로 하지 않습니다. 예: "산양유"와 "염소젖"
  - 이유: 들어 있는 것이 확실한데 "확인 필요"로 알리면 알레르기 원료를 놓칠 수 있습니다.
- 7번은 [팀 결정](decisions.md) 4번입니다. 반대로 계란 알레르기인데 닭고기가 든 상품은 7번에 해당하지 않습니다.
- 먹지 않는 상품은 422로 답합니다. 옷이나 장난감을 `safe`나 `unknown`으로 답하면 안전하다고 오해하거나 추천에서 밀릴 수 있습니다. 옷 소재는 여기서 판정하지 않습니다.

비교하는 코드는 `backend/app/snack_verdicts/service.py`의 `judge_allergy` 한 곳에만 두고, 추천과 상품 상세가 함께 씁니다. 추천과 화면은 먹는 상품일 때만 부릅니다.

### 판정 API

`GET /api/pets/{petId}/snack-verdicts/{productId}` (로그인 필요, 내 강아지만)

```json
{
  "verdict": "has",
  "reason": null,
  "allergens": ["닭"],
  "ingredients": [
    { "rawName": "치킨 30%", "verdict": "has" },
    { "rawName": "가금류 10%", "verdict": "unknown" },
    { "rawName": "연어 60%", "verdict": "safe" }
  ]
}
```

- `reason`은 `unknown`일 때만 있습니다. 이유가 여러 개면 위 표에서 먼저 나오는 것입니다.
  - 이유에 따라 보호자가 할 일이 다릅니다. 예: 알레르기 입력, 판매자에게 원료 확인
  - 추천은 `verdict` 3가지만 보면 됩니다.
- 알레르기가 "없음"이라 `safe`인지는 강아지 프로필의 `allergyStatus`로 구분합니다.
- `allergens`는 상품에 들어 있는 강아지의 알레르기입니다. 보호자가 적은 이름이고, `has`가 아니면 `[]`입니다.
- `ingredients`는 원료마다 같은 표로 판정한 결과입니다. 상품에 적힌 순서가 아닙니다.

### 화면에서 지킬 것

- `unknown`은 "확인 필요"로 보여 주고, `reason`마다 보호자가 할 일을 다르게 안내합니다.
- 상품을 여러 개 비교할 때 판정을 못 불러온 상품은 그 상품만 "판정을 불러오지 못함"으로 표시하고 추천하지 않습니다.
- 예시 원료인 상품 3개(와이즈테일, 뽀시래기, 조공)는 제목을 "원료 정보(예시)"로 씁니다. API로는 알 수 없어 `frontend/src/features/catalog/productInfo.ts`에 상품 ID를 임시로 적었습니다. DB를 실제 원료로 바꾸면 그 ID를 지웁니다.
