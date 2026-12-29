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
  - JPG, PNG, WebP만 15MB까지 받습니다. 확장자가 아니라 파일 내용으로 확인합니다.
- 프론트의 `DogProfile`(`frontend/src/entities/pet/types.ts`)은 강아지 API 응답과 같은 모양이고, 정면 사진 주소인 `photoUrl`만 더 있습니다. 화면은 새로 고른 방향만 올리고 지운 방향만 지웁니다. 3D 정보는 아직 그 브라우저에만 강아지별로 저장합니다.
- 견종을 화면에 보여 줄 때는 `frontend/src/entities/pet/breeds.ts`의 이름을 씁니다. `seed.py`의 `BREED`를 고치면 이 파일도 똑같이 고칩니다.
- 화면은 고친 칸만 PATCH로 보냅니다. 알레르기는 저장하기 직전에 다시 읽어, 그 사이 다른 곳에서 더한 원료를 지우지 않습니다.
- 알레르기 저장 규칙
  - PATCH로 보낸 `allergies`는 저장된 목록을 전부 바꿉니다. 하나만 더할 때는 `POST /api/pets/{petId}/allergies`를 씁니다.
  - `code`를 안 보내면 백엔드가 이름으로 찾습니다. 사전에 없는 이름은 `code`를 `null`로 저장하고 "모름"으로 판정합니다. 이름과 맞지 않는 `code`는 422입니다.
  - 저장된 원료가 있는데 `allergyStatus`만 `none`이나 `unknown`으로 보내면 422입니다. 지우면 되살릴 수 없으므로, 보호자에게 먼저 확인받고 `allergies: []`를 함께 보냅니다.
  - `allergyStatus`가 `has`면 원료가 하나 이상 있어야 합니다. 알레르기가 있지만 원인을 모르면 `unknown`을 씁니다.

- 대화에서 말한 변화 (`pet_changes`, 2026-12-29)
  - 보호자가 말한 새 알레르기, 실측값, 체중 변화를 대화별로 적습니다. 코드는 `backend/app/pet_changes/`에 있습니다.
  - `kind`는 `allergy`, `neck_cm`, `chest_cm`, `back_cm`, `weight_kg`, `weight_loss`, `weight_gain`입니다. 치수와 몸무게에는 `value`, 알레르기에는 `name`이 꼭 있어야 합니다.
  - **대화 중의 판정은 `pets.get_pet`이 아니라 `effective_pet(db, user_id, pet_id, session_id)`로 읽습니다.** 저장된 프로필에 이 대화의 변화를 겹친 값입니다. 알레르기는 더하기만 하므로 저장에 실패하거나 체크를 풀어도 이번 제한이 풀리지 않습니다.
  - API는 모두 `/api/pets/{petId}/changes` 아래에 있습니다.

    | 주소 | 하는 일 |
    | --- | --- |
    | `GET ?sessionId=` | `changes`(이 대화의 변화와 전에 저장한 변화)와 `remeasure`(다시 잴 치수)를 줍니다 |
    | `POST` | 이번 대화에 적용합니다. 같은 종류의 저장 전 값은 새 값으로 바뀝니다 |
    | `POST /save` | 체크한 것만 프로필에 저장합니다. 항목마다 `saved` 또는 `failed`와 이유를 줍니다. 카드에 보여 준 `before`와 지금 프로필이 다르면 저장하지 않습니다 |
    | `POST /{changeId}/void` | 잘못 말한 것 하나만 무효로 합니다. 알레르기는 `releaseAllergy: true`가 있어야 합니다. 저장한 알레르기는 프로필 화면에서 지웁니다. 저장한 치수가 아직 프로필에 있으면 409입니다. 맞는 값을 먼저 저장한 뒤 무효로 합니다 |
  - 체중 변화보다 나중에 잰 가슴둘레 기록이 없으면 `remeasure`에 `chest_cm`이 들어갑니다. 체중으로 치수를 추정하지 않습니다. `happenedOn`이 없는 실측은 언제 쟀는지 몰라 재측정으로 보지 않습니다. `pets.updated_at`은 측정일이 아닙니다.
  - 저장하지 않은 줄은 하루가 지난 뒤 같은 강아지의 다른 대화에서 변화를 적을 때 지웁니다.

## ⚠️ 아직 맞지 않는 코드 (2026-12-26 dev)

따라 하지 않습니다. 이 코드를 고치는 것도 먼저 확인받습니다.

- 프론트에는 `gender`, `neuterStatus`를 넣는 칸이 아직 없습니다. API는 받습니다.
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
