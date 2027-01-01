# 강아지 (담당: silverzzo)

> ❓ **"✅"가 붙은 부분, DB 코드에 있는 것, [팀 결정](decisions.md)에서 정한 것을 빼고 모두 제안입니다.** AI는 제안으로 개발하기 전에 사용자에게 확인받습니다. 방법은 [README](README.md)에 있습니다.

## ✅ 정해진 것 (2026-12-26 dev)

아래 제안과 다르면 이쪽이 기준입니다.

- DB는 `backend/app/pets/models.py`에 있습니다. 성별, 중성화, 알레르기 상태, 사진 방향의 값은 아래 제안과 같습니다.
- 견종은 `seed.py`의 `BREED` 코드로 저장합니다. 목록에 없는 견종은 `etc`, 모르면 `null`입니다.
- 3D 강아지 정보는 `pet_models` 표에 있습니다. 아래 제안에는 없는 내용입니다.
- 강아지 API는 `GET/POST /api/pets`, `GET/PATCH /api/pets/{petId}`, `POST /api/pets/{petId}/allergies`입니다. 필드는 아래 "강아지 정보" 표에서 `imageUrl`을 빼고 `images`를 더한 것입니다.
- 강아지 사진 (`pet_images`)
  - 올리기와 바꾸기는 `PUT /api/pets/{petId}/images/{angle}`, 지우기는 `DELETE /api/pets/{petId}/images/{angle}`입니다. 사진은 form의 `file` 칸에 한 장씩 보냅니다. 올리면 강아지 정보 전체를 돌려줍니다.
  - 방향마다 한 장입니다. 같은 방향에 다시 올리면 바뀝니다.
  - 강아지를 조회하면 `images: [{ angle, imageUrl }]`이 함께 옵니다. 사진이 없으면 빈 목록입니다.
  - ✅ 3D가 만들어진 사진은 마지막으로 올린 때부터 7일 동안 바꾸거나 더하거나 지울 수 없습니다(409, 2027-01-01 hoon2005 결정, #107). 3D를 못 만든 사진과 정면이 없는 강아지는 언제든 바꿉니다. 다시 바꿀 수 있는 때는 강아지 조회의 `photosLockedUntil`이고, 지금 바꿀 수 있으면 `null`입니다. 날수는 백엔드 설정 `PHOTO_CHANGE_DAYS`이고 0이면 제한이 없습니다.
  - JPG, PNG, WebP만 15MB까지 받습니다. 확장자가 아니라 파일 내용으로 확인합니다.
- 프론트의 `DogProfile`(`frontend/src/entities/pet/types.ts`)은 강아지 API 응답과 같은 모양이고, 정면 사진 주소인 `photoUrl`만 더 있습니다. 화면은 새로 고른 방향만 올리고 지운 방향만 지웁니다. 3D 정보 중 사진으로 만든 3D의 번호는 아래 API로 서버에 저장하고, 비슷한 강아지를 고른 결과(`base_model`, `look`)는 아직 그 브라우저에만 강아지별로 저장합니다.
- 사진으로 만든 3D의 번호 (`pet_models.custom_model_id`, `photo_key`, #565)
  - `GET /api/pets/{petId}/custom-model`은 `{ "customModelId", "photoKey" }`를 줍니다. 저장한 것이 없거나 그 뒤에 사진이 바뀌었으면 둘 다 `null`입니다.
  - `PUT /api/pets/{petId}/custom-model`에 같은 모양으로 보내 저장합니다. 화면이 3D가 다 만들어진 뒤에 부릅니다. `photoKey`가 지금 사진과 다르면 409입니다. 남의 강아지는 둘 다 404입니다.
  - 번호를 알면 누구나 3D 파일을 받을 수 있습니다. 다른 보호자에게 줄 때는 봐도 되는 사람인지 먼저 확인하고 `app.pet_models.service.custom_model_ids`로 읽습니다.
  - `photoKey`는 사진의 방향과 파일 경로로 계산합니다. 화면(`petModel.ts`의 `photoKeyOf`)과 백엔드(`pet_models/photo_key.py`)를 함께 고칩니다.
- 산책 성향(`walk_greeting`, `walk_bite`, `walk_pace`, `walk_minutes`)은 [산책 모임](walk.md) API로 주고받습니다. 강아지 API에는 넣지 않습니다.
- 견종을 화면에 보여 줄 때는 `frontend/src/entities/pet/breeds.ts`의 이름을 씁니다. `seed.py`의 `BREED`를 고치면 이 파일도 똑같이 고칩니다.
- 화면은 고친 칸만 PATCH로 보냅니다. 알레르기는 저장하기 직전에 다시 읽어, 그 사이 다른 곳에서 더한 원료를 지우지 않습니다.
- 알레르기 저장 규칙
  - PATCH로 보낸 `allergies`는 저장된 목록을 전부 바꿉니다. 하나만 더할 때는 `POST /api/pets/{petId}/allergies`를 씁니다.
  - `code`를 안 보내면 백엔드가 이름으로 찾습니다. 사전에 없는 이름은 `code`를 `null`로 저장하고 "모름"으로 판정합니다. 이름과 맞지 않는 `code`는 422입니다.
  - 저장된 원료가 있는데 `allergyStatus`만 `none`이나 `unknown`으로 보내면 422입니다. 지우면 되살릴 수 없으므로, 보호자에게 먼저 확인받고 `allergies: []`를 함께 보냅니다.
  - `allergyStatus`가 `has`면 원료가 하나 이상 있어야 합니다. 알레르기가 있지만 원인을 모르면 `unknown`을 씁니다.

- 대화에서 말한 변화 (`pet_changes`, 2026-12-29)
  - 보호자가 말한 새 알레르기, 실측값, 체중 변화를 대화별로 적습니다. 코드는 `backend/app/pet_changes/`에 있습니다.
  - `kind`는 `allergy`, `no_allergy`, `neck_cm`, `chest_cm`, `back_cm`, `weight_kg`, `weight_loss`, `weight_gain`입니다. 치수와 몸무게에는 `value`, 알레르기에는 `name`이 꼭 있어야 합니다.
  - `no_allergy`는 보호자가 "알레르기가 없다"고 한 말입니다. `value`와 `name`은 보내지 않습니다.
    - 알레르기를 아직 모르는(`unknown`) 강아지를 이번 대화에서 `none`으로 판정합니다. `/save`로 저장하면 프로필도 `none`이 됩니다.
    - **이미 아는 알레르기는 풀지 않습니다.** 프로필이나 이번 대화에 알레르기 원료가 있으면 적지 않고 지금 목록을 그대로 답합니다. 나중에 알레르기를 말하면 `no_allergy`는 무효가 됩니다.
    - 표에는 `kind`가 `allergy`이고 `name`이 `null`인 줄로 적습니다. 이름을 빠뜨린 `allergy`는 422입니다.
  - **대화 중의 판정은 `pets.get_pet`이 아니라 `effective_pet(db, user_id, pet_id, session_id)`로 읽습니다.** 저장된 프로필에 이 대화의 변화를 겹친 값입니다. 알레르기는 더하기만 하므로 저장에 실패하거나 체크를 풀어도 이번 제한이 풀리지 않습니다.
  - API는 모두 `/api/pets/{petId}/changes` 아래에 있습니다.

    | 주소 | 하는 일 |
    | --- | --- |
    | `GET ?sessionId=` | `changes`(이 대화의 변화와 전에 저장한 변화)와 `remeasure`(다시 잴 치수)를 줍니다 |
    | `POST` | 이번 대화에 적용합니다. 같은 종류의 저장 전 값은 새 값으로 바뀝니다 |
    | `POST /save` | 체크한 것만 프로필에 저장합니다. 항목마다 `saved` 또는 `failed`와 이유를 줍니다. 카드에 보여 준 `before`와 지금 프로필이 다르면 저장하지 않습니다 |
    | `POST /{changeId}/void` | 잘못 말한 것 하나만 무효로 합니다. 알레르기는 `releaseAllergy: true`가 있어야 합니다. 저장한 알레르기는 프로필 화면에서 지웁니다. 저장한 치수가 아직 프로필에 있으면 409입니다. 맞는 값을 먼저 저장한 뒤 무효로 합니다 |
  - 체중 변화와 같은 날이나 그 뒤에 잰 가슴둘레 기록이 없으면 `remeasure`에 `chest_cm`이 들어갑니다. 같은 날이면 어느 쪽을 먼저 말했는지는 보지 않습니다. 체중으로 치수를 추정하지 않습니다. `happenedOn`이 없는 실측은 언제 쟀는지 몰라 재측정으로 보지 않습니다. `pets.updated_at`은 측정일이 아닙니다. 체중 변화를 말한 뒤 프로필 화면(`PATCH /api/pets/{petId}`)에서 가슴둘레를 다른 값으로 고치면 그날 잰 것으로 보고 `pet_changes`에 저장된 기록을 남깁니다.
  - 저장하지 않은 줄은 하루가 지난 뒤 같은 강아지의 다른 대화에서 변화를 적을 때 지웁니다.

- ✅ 다시 물어볼 변화 (`GET /api/pets/{petId}/follow-up`, 2026-12-29)
  - 첫 화면에서 "살 빠졌다고 한 지 2주 됐어요"처럼 다시 물을 몸무게 변화 하나를 줍니다. 없으면 `null`입니다. AI를 부르지 않고 아무것도 저장하지 않습니다.
  - 응답: `{ "changeId": "…", "kind": "weight_loss", "saidOn": "2026-12-15", "days": 14 }`
    - `kind`는 `weight_loss`, `weight_gain` 중 하나입니다.
    - `saidOn`은 변화를 본 날(`happened_on`)이고, 모르면 말한 날입니다. `days`는 그날부터 오늘까지의 날수입니다. 날짜는 한국 시간으로 셉니다.
  - 프로필에 저장했고 취소하지 않은 변화 중 14일 이상 지난 가장 최근 것입니다. 14일은 팀 확인이 필요합니다([팀 결정](decisions.md)). 그 뒤에 잰 몸무게(`weight_kg`)를 대화에서 저장했으면 `null`입니다. `happenedOn`이 없는 몸무게는 언제 쟀는지 몰라 세지 않습니다.
  - 프로필 화면에서 직접 고친 몸무게는 언제 쟀는지 남지 않아 확인하지 못합니다.

- 다시 판정하기 (`POST /api/pets/{petId}/recheck`, 2026-12-29)
  - 장바구니 상품과 최근 구매를 이 대화에서 말한 변화까지 넣어 다시 판정합니다. 결과는 저장하지 않습니다. 코드는 `backend/app/pet_changes/recheck.py`에 있습니다.
  - 요청: `{ "sessionId": "…", "items": [{ "productId": "…", "optionId": "…" }], "purchases": "food" }`
    - **`sessionId`는 꼭 보냅니다.** 빠지면 422입니다. 대화가 없는 화면만 `null`을 보냅니다. `null`이면 저장 전 알레르기가 반영되지 않습니다.
    - `sessionId`는 채팅과 같은 기준으로 확인합니다. 저장된 프로필로 대신 판정하지 않습니다.
      - 없는 대화, 다른 보호자나 강아지의 대화: 404 `이어서 볼 대화를 찾을 수 없어요.`
      - 마지막 답변 뒤 30분이 지난 대화: 404 `이어서 볼 대화가 만료됐어요.`
      - 대화는 첫 답변이 저장될 때 생깁니다. 그 전의 번호도 404입니다.
    - `items`는 100개까지입니다. `purchases`는 `food`, `clothes`, `null` 중 하나입니다.
  - 최근 구매는 `food`면 90일 안에 산 사료·간식·영양제 중 최근 20개 상품, `clothes`면 기간 제한 없이 최근 10개 옵션입니다. 여러 번 산 것은 하나로 셉니다. 넘친 개수는 `uncheckedCount`로 주고, 0이 아니면 화면에 꼭 알립니다.
  - `verdict`는 먹거리 `safe` / `has` / `unknown`, 옷 `fit` / `ambiguous` / `unfit` / `unknown`, 판정하지 않는 상품 `not_applicable`입니다. 옷은 고른 옵션의 사이즈만 판정합니다. `reason`은 이유를 적은 글입니다.
  - 판매가 끝났거나 옵션을 찾지 못한 상품도 빼지 않고 `unknown`으로 줍니다.
  - `items`는 보낸 순서, `purchases`는 문제가 있는 것부터입니다. `basis`는 판정에 쓴 강아지 정보입니다. `basis.remeasure`가 비어 있지 않으면 옛 치수로 판정한 것입니다.
  - 원료는 지금 상품 정보로 봅니다. 보호자가 샀다는 것만 알 수 있으므로 "먹었다"고 쓰지 않습니다.

## ⚠️ 아직 맞지 않는 코드 (2026-12-26 dev)

따라 하지 않습니다. 이 코드를 고치는 것도 먼저 확인받습니다.

- ✅ 강아지 프로필 기본 정보에서 `gender`, `neuterStatus`를 수정하고 요약에서 확인합니다. 처음 등록할 때 두 값은 `unknown`으로 저장합니다.
- `frontend/src/entities/pet/types.ts`의 `MockPetProfile`은 데모 로그인용이고 `backLengthCm`, `confirmedAllergens`를 씁니다.

## 강아지 정보

`DogProfile`을 기준으로 하나만 씁니다.

| 필드 | 값 | 바뀌는 점 |
| --- | --- | --- |
| `petId` | string | 추가 |
| `name` | string |  |
| `breed`, `birthDate`, `imageUrl` | string 또는 null | 나이는 저장하지 않고 `birthDate`로 계산 |
| `isBirthDateEstimated` | boolean |  |
| `weightKg`, `neckCm`, `chestCm`, `backCm` | number 또는 null | `backLengthCm`은 쓰지 않음 |
| `allergyStatus` | `unknown` / `none` / `has` |  |
| `allergies` | `{ code, name }[]` | `confirmedAllergens`는 쓰지 않음. `code`는 공통코드 `INGREDIENT` 값이고, 목록에 없는 원료는 `null`. DB에서는 `pet_allergies` 표에 저장 |
| `preferences` | `{ like: string[], dislike: string[] }` | ✅ 한글 문구로 저장하고 상품과 비교할 때만 [태그 대응표](product-tags.md)에서 영문 코드를 찾는다. 없으면 각 값은 빈 목록이다. |
| `gender` | `male` / `female` / `unknown` |  |
| `neuterStatus` | `neutered` / `intact` / `unknown` |  |

## 강아지 사진 (`pet_images`)

| 필드 | 값 |
| --- | --- |
| `imageId` | string |
| `petId` | string |
| `s3Key` | string. S3 안의 파일 위치. 화면에는 `imageUrl`로 바꿔 보낸다 |
| `angle` | `front` / `left` / `right` / `back` / `belly` / `unknown`. 모르면 `unknown` |
| `isMain` | boolean. 대표 사진이면 true |
| `createdAt` | 시간대가 있는 ISO 8601 |

- 커뮤니티에 올리는 사진이 개 사진이 아니면??
  - 개 사진인데 콩이가 아니면?
- angle 은 llm 이나,., 판정 모델같은거 붙이기
