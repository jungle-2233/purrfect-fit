# 사이즈 판정과 간식 판정 (담당: silverzzo)

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

## ✅ 정해진 것 (2026-12-26 dev)

아래 제안과 다르면 이쪽이 기준입니다.

- 판정 결과는 DB에 저장하지 않고 계산합니다(`backend/AGENTS.md`).
- 사이즈 판정의 기준과 API는 아래 "사이즈 판정"대로 합니다. 코드는 `backend/app/size_verdicts/`에 있습니다.

## ⚠️ 아직 맞지 않는 코드 (2026-12-26 dev)

따라 하지 않습니다. 이 코드를 고치는 것도 먼저 확인받습니다.

- 프론트 사이즈 판정(`frontend/src/features/size-check/fit.ts`)은 여유 0\~5cm만 보고 "애매"가 없습니다. 판정 API에 연결할 때 지웁니다.
- 프론트 간식 판정(`frontend/src/features/catalog/ingredients.ts`)에는 아래에 없는 `unknownDog`, `noAllergy` 값이 있습니다.

## ❓ 특히 확인할 것

- 권장 몸 치수(`body`)로 적힌 상품을 판정하는 방법은 정하지 않았습니다. 정할 때까지 `unknown`입니다.
- 계란은 원료 코드(`seed.py`)에 `egg`로 있습니다. 닭 알레르기가 있을 때 계란은 "모름"으로 둡니다. 닭·계란 규칙을 백엔드에 만들려면 만들기 전에 확인받습니다.

## ✅ 사이즈 판정

### 여유 기준

먼저 이 숫자로 만들고, 착용 후기를 보고 고칩니다. 고칠 때는 `backend/app/size_verdicts/service.py`의 숫자도 함께 바꿉니다.

여유는 옷 치수에서 강아지 치수를 뺀 값입니다. 사이즈표의 숫자가 옷을 잰 치수일 때만 쓰고, 권장 몸 치수에는 쓰지 않습니다. `sizeMeasureType`이 `body`이거나 `null`이면 `unknown`입니다.

| 판정 | 가슴: 안 늘어나는 옷 (패딩, 무스탕 등) | 가슴: 늘어나는 옷 (니트, 티셔츠 등) | 목·등 |
| --- | --- | --- | --- |
| 맞음 `fit` | 2\~5cm | 0\~5cm | 0\~5cm |
| 애매 `ambiguous` | 0\~2cm 미만, 5cm 초과\~7cm | -2\~0cm 미만, 5cm 초과\~7cm | 5cm 초과\~7cm |
| 안 맞음 `unfit` | 0cm 미만, 7cm 초과 | -2cm 미만, 7cm 초과 | 0cm 미만, 7cm 초과 |

- 한 부위라도 `unfit`이면 다른 부위의 치수를 몰라도 `unfit`입니다. `unfit`이 없고 모르는 치수가 있으면 `unknown`입니다. 모두 알면 가장 나쁜 판정을 따릅니다.
- `isStretchy`가 `null`이면 안 늘어나는 옷 기준을 씁니다.
- "28\~32cm"처럼 범위로 적힌 치수는 몸이 범위 안이면 여유 0cm이고 `fit`입니다. 몸이 28cm보다 작으면 28cm, 32cm보다 크면 32cm와 비교합니다. 조여서 맞출 수 있으므로 여유가 적다는 이유로 `ambiguous`가 되지는 않습니다.
- 근거: 펫프렌즈 상품 사이즈표의 안내(오차 1\~3cm, 패딩은 2\~3cm 여유 권장, 신축성이 없거나 두꺼울수록 여유 있게)와 해외 강아지 스웨터 도안([여유 2.5\~5cm](https://www.ravelry.com/patterns/library/playtime-dog-sweater), [2.5cm 작은 것부터 5cm 큰 것까지](https://www.ravelry.com/patterns/library/ursa-canis))입니다.
- 7cm와 -2cm, 목·등 기준은 AI가 정한 값입니다. 착용 후기로 확인한 숫자가 아닙니다.

### 상품 전체 판정

- 맞는 사이즈가 하나라도 있으면 `fit`입니다. 없으면 `ambiguous`, `unknown`, `unfit` 순서로 있는 것을 씁니다. 모르는 사이즈가 맞을 수도 있어 `unfit`보다 `unknown`이 먼저입니다.
- 맞는 사이즈가 여러 개면 가장 작은 것을 추천합니다. `fit`인 사이즈가 없으면 추천하지 않습니다.
- 추천은 재고를 보지 않습니다. 품절인 사이즈도 맞으면 그대로 추천합니다. 재고에 따라 추천이 바뀌면 판정을 믿기 어렵기 때문입니다.
- `closestSizeId`는 전체 판정이 `ambiguous`나 `unfit`일 때만 있습니다. 전체 판정과 같은 판정을 받은 사이즈 중 `fit` 기준에서 가장 적게 벗어난 것이고, 똑같으면 작은 사이즈입니다. 사이즈마다 가장 많이 벗어난 부위로 비교합니다.

### 화면에서 지킬 것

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
  ]
}
```

- `slackCm`은 여유(cm)입니다. 음수면 옷이 작고, 비교할 수 없으면 `null`입니다.

## 간식 판정

DB에 저장하지 않고, 필요할 때마다 `pet_allergies`와 `product_ingredients`의 원료 코드를 비교합니다. 위에서부터 차례로 확인합니다.

`product_ingredients` → 어케 되어있는지 확인 필요

| 순서 | 상황 | 판정 |
| --- | --- | --- |
| 1 | 강아지의 알레르기가 "없음"이다 | `safe` |
| 2 | 같은 원료 코드가 있다 | `has` (추천에서 제외) |
| 3 | 알레르기를 아직 모른다 / 코드가 없는 알레르기나 원료가 있다 / 원료 정보가 없다 / 닭 알레르기인데 계란이 들어 있다 | `unknown` (확인 필요) |
| 4 | 모두 확인했고 겹치는 것이 없다 | `safe` |

비교하는 코드는 한 곳에만 두고, 추천과 상품 상세가 함께 씁니다.
