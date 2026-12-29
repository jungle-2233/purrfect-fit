# 상품 사진으로 3D 옷 자료 만들기

상품 사진과 사이즈표로, `/pet-agent`의 3D 강아지가 입을 옷 자료를 만든다. 사이트 빌드에는 들어가지 않는다.
쓰는 방법은 두 가지다. 상품을 등록하면 [저절로 만들거나](#상품을-등록하면-저절로-만들기), 사진 한 장으로 [직접 한 벌을 넣는다](#새-옷-한-벌-넣기).
옷 모양은 여기서 만들지 않는다. 여기서는 무늬 그림과 숫자만 만들고, 모양은 옷을 누를 때 화면 코드(`frontend/src/components/dog-3d/clothes/`)가 강아지 치수와 사이즈표로 계산한다.

## 상품을 등록하면 저절로 만들기

옷 만드는 서버를 켜 두고, `backend/.env`에 `DOG_CLOTHES_URL=http://127.0.0.1:8101`과 AI 설정(`LLM_PROVIDER`, `LLM_MODEL`, 키. 사진만 다른 AI로 읽으려면 `PHOTO_LLM_PROVIDER`, `PHOTO_LLM_MODEL`)을 적은 뒤 백엔드를 켠다.

```bash
uv venv
uv pip install -r requirements.txt
uv run python src/server.py
```

그러면 백엔드(`backend/app/product_models/`)가 5초마다 새 옷 상품을 찾아 만든다. 어떻게 등록했는지는 상관없고, DB에 상품과 사이즈가 있으면 된다.

1. 상세 사진을 조각으로 나누고 번호를 붙인다. (이 폴더)
2. 색상마다 쓸 사진을 고르고, 이름 있는 점 10개쯤(목과 밑단의 끝과 가운데 등)과 부품을 둘러싼 네모, 부품이 있는지 없는지를 답한다. 날개, 방울, 가방, 지퍼, 단추처럼 튀어나온 부품은 이름과 네모를 따로 답한다. (백엔드의 AI)
3. AI의 점은 자주 엉뚱한 곳을 짚으므로, 부품의 네모와 사진 속 옷의 윤곽에 맞춰 바로잡는다. 점과 점 사이는 윤곽을 따라 잇고, 실제 가장자리와 솔기에 맞춘다. 색과 치수를 재어 무늬 그림과 `item.json` 값을 만든다. (이 폴더)
4. 무늬 그림은 사진 저장소에, 나머지는 `product_models` 표에 저장한다. (백엔드)

- 펼친 등 쪽 사진과 배 쪽 사진이 함께 있으면 가장 비슷하다. 배 쪽 사진이 없는 색은 다른 색의 배 쪽 사진을 그 색으로 물들인다. 펼친 사진이 아예 없으면 옆모습 사진 한 장으로 만든다.
- 고른 사진은 한 장씩 AI에게 다시 보여 어느 쪽인지 묻는다. 등 쪽, 배 쪽, 옆모습이 바뀌었으면 자리를 바꾸고, 손에 들었거나 일부만 나온 사진은 버린다. 등 쪽이나 배 쪽 사진이 없으면 다른 글로 한 번 더 고른다(`backend/app/product_models/choose_photos.py`).
- AI는 상품마다 7~12번 부른다. 색마다 옷을 놓은 자세가 다르면 색마다 4~10번씩 더 부르고, 많아도 여섯 색까지만 따로 읽는다.
- 튀어나온 부품은 `src/raised.py`가 입체로 바꾼다. 테두리는 네모 안의 사진에서 오려 내고, 두께와 일어선 각도는 이름마다 정해 둔 값(`SHAPES`)을 쓴다. 너무 크거나 옷 밖에 있는 답은 버리고, 버린 부품은 사진의 무늬로 남는다. 옆모습 사진 한 장으로 만드는 옷에는 붙이지 않는다. 새 이름을 더할 때는 `backend/app/product_models/`의 `prompts.py`(`RAISED`)와 `read_clothes.py`(`RaisedPart`), `SHAPES`를 함께 고친다.
- AI가 필요한 점을 빠뜨리거나 옷처럼 안 생긴 몸판이 나오면(`src/doubt.py`) 사진을 한 번 더 읽는다. 두 번째도 배 쪽만 이상하면 등 쪽 사진만으로 만들고, 등 쪽이 이상하면 옷만 옆으로 눕혀 찍은 사진으로 만든다. 그런 사진도 없으면 만들지 않는다. 점을 빠뜨린 답은 백엔드 로그의 "읽지 못한 AI의 답"에 남는다.
- 실패한 이유는 `product_models.failure_reason`에 남는다. AI나 이 서버가 잠깐 막힌 것이면 15분 뒤에 다시 하고, 하루가 지나면 그만둔다. 까닭 없이 `cannot_make`만 적힌 것은 사진을 다시 보지 않던 때의 실패라서 저절로 한 번 다시 만든다.
- AI를 부르는 한도(무료 키는 1분과 하루에 부를 수 있는 횟수가 적다)에 걸리면 AI 회사가 알려 준 시간만큼 기다렸다가 막힌 것만 다시 부른다. 하루 한도를 다 썼으면 기다리지 않고 15분마다 다시 해 본다. 받은 이유는 백엔드 로그의 "AI 호출 실패"에 남는다.
- 다시 만들 때는 `backend/`에서 실행한다. 저장된 사진 대신 내 컴퓨터의 사진을 써도 된다.

  ```bash
  uv run python -m app.product_models.make <상품 번호> [상세1.jpg …]
  ```

- 사이즈가 아직 없는 옷은 백엔드가 상품 사진의 사이즈표를 먼저 읽어 채운다(`READ_SIZES_PER_DAY`를 켰을 때, `backend/app/products/watch_sizes.py`). 이때 이 서버가 표가 있는 자리만 잘라 키운다.
- 만들어진 옷은 내 옷장의 "입혀보기"로 확인한다. S3를 쓰면 버킷에 사이트 주소를 허용하는 CORS 설정이 있어야 무늬가 보인다.
- 이 서버는 이 컴퓨터에서만 열린다. 백엔드와 같은 컴퓨터에서 켠다.

| `failure_reason` | 뜻 |
| --- | --- |
| `no_photo`, `no_sizes` | 읽을 사진이나 사이즈표가 없다 |
| `no_clothes_photo` | 옷 전체가 나온 사진이 없다 |
| `cannot_make: …` | AI가 자리를 두 번 다 잘못 짚었다. 옷처럼 안 생긴 몸판도 여기서 거른다. 뒤의 글자는 `src/doubt.py`의 이유다 |
| `maker_off` | 만드는 도중에 이 서버가 꺼졌다 |
| `ai_rejected` | AI가 보낸 내용을 거절했다. 다시 해도 같으므로 로그의 이유를 보고 코드를 고친 뒤 손으로 다시 만든다 |
| `ai_validation_error` | AI가 필요한 점을 두 번 다 빠뜨렸거나 답의 모양이 틀렸다 |
| `ai_…` | AI를 부르지 못했다. 뒤의 글자는 `backend/app/core/ai.py`의 이유다 |

## 새 옷 한 벌 넣기

처음 한 번만 설치한다. `tools/dog-clothes` 폴더에서 실행한다.

```bash
uv venv
uv pip install -r requirements.txt
```

1. **사진을 고른다.** 옷만 반듯하게 펼쳐 놓고 등 쪽을 찍은 사진이어야 한다. 배경은 단색이고, 옷이 잘리지 않아야 한다. 강아지가 입은 사진으로는 안 된다.
2. **`products/<상품>.json`을 만든다.** 비슷한 옷의 파일을 복사해서 아래 표대로 고친다.
3. **실행한다.** 한 벌에 몇 초에서 십몇 초 걸린다.

   ```bash
   uv run python src/make_item.py products/likalika-1650-cream.json 등사진.jpg ../../frontend/public/dress-test
   ```

4. **`check/<상품>.jpg`를 눈으로 본다.** 옷이 아닌 곳은 어둡고, 선이 제자리에 있으면 된다. 초록은 목선, 분홍은 세운 목의 끝, 파랑은 밑단 띠의 시작, 빨강은 맨 위와 맨 아래다.
5. `/pet-agent`의 "테스트용 옷" 칸에 저절로 나온다.

옷의 종류를 알면 `products/<상품>.json`에 `"kind": "padding-vest"`처럼 한 줄을 더 적는다. 두께, 옷감의 결, 누빔, 부품이 그 종류의 기본값으로 채워진다. 아래 "옷의 종류"를 본다.

점이 틀렸으면 `products/<상품>.json`에 틀린 것만 적고 다시 실행한다. 이름은 만들어진 `item.json`의 `points`와 같다. 예: `"fix": { "neckFront": 372 }`

## 사람이 적는 것

| 칸 | 뜻 |
| --- | --- |
| `productId`, `name`, `color`, `sourceUrl` | 상품 정보. 색이 다르면 상품을 따로 만든다 |
| `kind` | 옷의 종류. 안 적어도 되지만, 적으면 두께와 옷감의 결, 부품까지 그 종류답게 나온다 |
| `templateType` | 옷의 틀. `vest`(조끼·민소매), `tshirt`(소매 있는 옷), `poncho`(판초), `coverall`(뒷다리까지 덮는 올인원) |
| `sizes` | 사이즈표. 목(`neckCm`)과 가슴(`chestCm`)은 한 바퀴 길이, 등(`backCm`)은 목솔기에서 밑단까지. 단면으로 적힌 표는 2배로 적는다 |
| `sizes`의 `collarCm`, `sleeveCm`, `bellyCm`, `widthCm`, `legCm` | 세운 목 높이, 소매 길이, 배 쪽 길이, 판초의 가로 폭, 올인원의 뒷다리 길이. 표에 있을 때만 적는다. `kind` 없는 `tshirt`는 `sleeveCm`, `poncho`는 `widthCm`가 꼭 필요하다 |
| `material` | `thicknessMm`(천 두께, 눈으로 짐작), `adjustable`(끈이나 벨크로로 조이는 옷), `bump`(결이 도드라지는 정도), `weave`(몸판 옷감의 결), `trim`(목, 소매 끝, 밑단 띠의 결), `stitch`(튀어나온 박음질. `lines` 나란히 박은 줄 수, `everyMm` 땀 간격, `color` 실 색. 안 적으면 옷감에 맞게 정하고, `null`이면 없다) |
| `relief`, `parts` | 누빔과 부품. 종류의 기본값과 다를 때만 적는다. `null`로 적으면 뺀다 |
| `lining` | 안감 색 |
| `photoSize` | 사진 속 옷의 사이즈. 안 적으면 L로 본다 |
| `shape`, `fringeColor` | 판초만. 앞판 길이(`frontLength`, 등 길이의 몇 배), 술 길이(`fringeCm`)와 개수(`fringeCount`, 뒤와 앞), 술 색 |

## 옷의 종류

종류마다 새 틀을 만들지 않고, 틀 4개(`vest`, `tshirt`, `poncho`, `coverall`)에 옷감과 부품을 얹어 다르게 만든다. 값은 모두 `frontend/src/components/dog-3d/clothes/kinds.js`에 있다.

| 쇼핑몰 메뉴 | 종류(`kind`) |
| --- | --- |
| 패딩·코트 | `padding-vest` 패딩 조끼, `padding-hood` 후드 패딩, `harness-padding` 하네스 패딩, `coat` 코트, `mustang` 무스탕, `fleece-zip` 후리스 집업, `windbreaker` 바람막이, `raincoat` 우비, `poncho` 망토·판초 |
| 조끼 | `quilted-vest` 누빔 조끼, `tweed-vest` 트위드 조끼, `sleeveless` 나시, `reflective-vest` 반사 조끼 |
| 티셔츠·후드 | `tee` 티셔츠, `sweatshirt` 맨투맨, `hoodie` 후드티, `knit` 니트, `shirt` 셔츠, `dress` 원피스 |
| 쿨소재 | `cool-vest` 쿨 조끼 |

상품이 종류의 기본값과 다르면 다른 것만 적는다. 예를 들어 단추가 없고 주머니가 하나인 코트는 이렇게 적는다. 자리(`atCm`)는 [등 가운데에서 옆으로, 목솔기에서 아래로] 잰 cm다.

```json
"kind": "coat",
"material": { "thicknessMm": 5 },
"parts": { "buttons": null, "pockets": { "atCm": [[0, 16]], "widthCm": 7, "heightCm": 5 } }
```

| 부품(`parts`) | 적는 값 |
| --- | --- |
| `hood` 모자 | `depthCm` 깊이(안 적으면 등 길이의 0.36배), `thickMm` 두께(얇으면 주저앉는다), `color` 몸판과 다른 색일 때, `rimColor` 입구 색, `cordColor` 끈 색, `ears` 귀(`shape`는 `round`, `pointed`, `long`), `worn` 머리에 쓴 모습(강아지의 귀는 모자 안에 들어간다), `plush` 모자에 단 뿔·방울·리본 |
| `lapel` 카라 | `leafCm` 길이, `pointCm` 뾰족한 정도, `open` 벌어지는 쪽(`front`, `back`), `fluffy` 양털, `color` |
| `skirt` 치맛단 | `lengthCm` 길이, `full` 풍성한 정도, `color`, `lace` 레이스 |
| `pockets` 주머니 | `atCm`, `widthCm`, `heightCm`, `flapCm` 덮개, `color` |
| `buttons` 단추 | `atCm` 또는 사이즈마다 길이가 다른 옷이면 `atShare`(옆으로 cm, 목솔기 0 ~ 밑단 1), `on`(`back`, `belly`), `widthCm`, `color` |
| `zipper` 지퍼 | `on`(`back`, `belly`), `fromCm`, `toCm`, `neck` 세운 목 끝까지 올라가는지, `tapeColor`, `metalColor`, `toothMm` 이의 간격, `fromShare`·`toShare` 등 길이의 몫으로 적는 자리, `pullAt` 손잡이가 있는 끝(`neck`, `hem`) |
| `ring` 하네스 고리 | `atCm`, `kind`(`d` 반달, `a` 세모), `widthCm`, `wireMm` 굵기, `turnDeg`, `metalColor`, `leatherColor`(가죽 띠가 `raised`에 따로 있으면 `null`) |
| `straps` 끈과 버클 | 끈마다 `on`(`back`, `belly`), `atCm`, `turnDeg` 방향, `widthCm`, `lengthCm`, `color`, `buckles`(`kind`는 눌러 푸는 `release`, 길이 조절 고리 `slide`). 휘어서 지나가면 자리와 길이 대신 `path` |
| `raised` 사진 속 부품을 도톰하게 | 조각마다 `path` 지나는 길 또는 `at` 가운데와 `longCm`, `wideCm` 폭, `thickMm` 두께, `shape`(`flat` 가죽 띠·라벨·단추, `cord` 몰딩), `hard` 매끈한지, `cut` 따로 떼어 둔 사진, `color` 사진 대신 쓰는 색 |
| `plush` 튀어나온 조각 | 날개, 가방, 뿔, 방울, 와펜마다 `at` 붙은 자리, `outline` 테두리(cm), `thickMm` 두께, `standDeg` 옷에서 일어선 각도, `cut` 사진, `color`, `fur` 털, `details` 위에 얹은 것. 방울은 테두리 대신 `ballCm`, `stalkCm` |
| `velcro` 벨크로 덮개 | 덮개마다 `on`, `atCm`, `turnDeg`, `lengthCm`, `widthCm`, `color`, `loopCm` 덮개 밖으로 보이는 벨크로 |
| `lining` 털 안감 | `color`, `mm` 털 길이, `curl`, 겉으로 넘어온 폭 `neckCm`·`armCm`·`hemCm`(0이면 안쪽 털만 보인다), `lines` 솔기에 드러난 털 줄 |
| `frill` 프릴 | `edges` 자리들(`strap` 어깨끈, `neck` 목둘레, `hem` 밑단), `lengthCm`, `full`, `color`, `lace` |
| `cords` 조임끈 | `at` 다는 자리(`neck`, `cuff`, `hem`), `color` 끈과 스토퍼 색, `metalColor` 구멍 색 |

`raised`, `plush`, `straps`, `ring`, `velcro`, `lining`, `frill`의 나머지 값은 `clothes/`의 `raised.js`, `buckle.js`, `hardware.js`, `velcro.js`, `lining.js`, `frill.js`, `plush.js` 위쪽 설명에 있다.

사진에 이미 찍힌 단추나 주머니와 겹치면 `null`로 빼거나 자리를 사진에 맞춘다.

사진에 찍힌 가죽 띠, 몰딩, 끈, 라벨은 그대로 두면 옷에 그린 그림처럼 납작하게 보인다. `raised`와 `straps`의 `path`로 그 자리에 입체를 놓는다. 자리는 무늬 그림에서 읽는다: 가로는 왼쪽 배 가운데 -1, 등 가운데 0, 오른쪽 배 가운데 1, 세로는 목솔기 0, 밑단 1(세운 목은 목 끝이 -1)이다. `cut`이나 `color`가 없는 `raised`는 밑의 무늬를 그대로 덮어쓰므로 어긋나지 않는다. 그 밖의 부품은 밑의 그림을 무늬에서 지워야 같은 부품이 두 번 보이지 않는다.

### 종류별 견본

`frontend/public/dress-test/kind-*`는 상품이 아니라 종류마다 하나씩 만든 견본이다. **무늬, 색, 사이즈표는 모두 가상이다.** 색과 무늬는 `samples/kinds.json`에 적는다.

```bash
uv run python src/make_sample.py samples/kinds.json ../../frontend/public/dress-test
```

작은 사진(`thumb.webp`)은 이 명령이 만들지 않는다. 3D로 입힌 모습을 찍어 넣었다.

## 사이트에서 파는 옷

`frontend/public/product-clothes/`에는 처음부터 있던 상품의 3D 옷이 색상마다 한 폴더씩 있다. 이 상품들은 상세 사진이 DB에 없어 미리 만들어 두었다. `index.json`에 상품 UUID별로 폴더, 색 이름, 색상 버튼에 칠할 색을 적는다. 내 옷장의 "입혀보기"는 이 자료를 먼저 쓰고, 여기에 없는 상품은 저절로 만든 옷을 백엔드에서 불러온다. 둘 다 없으면 "아직 3D로 준비되지 않았어요"라고 나온다.

치수는 상품 상세의 사이즈표로 적었다. 사이즈표가 없는 방한 패딩 A·B는 가상 치수이고 `item.json`에 `"sizesGuessed": true`가 있다. 입은 모습을 보여 주는 데만 쓰고, 사이즈가 맞는지는 이 자료로 판정하지 않는다.

방한 패딩 A는 가로 320px 사진 한 장뿐이라, 등과 배의 물결 누빔은 사진에서 잰 색과 모양으로 새로 그렸다. 목의 양털은 무스탕 사진의 양털을 색만 바꿔 썼다. 넥워머패딩, 무스탕, 패딩 A, 트위드 조끼, 스노우팝, 하네스 패딩의 `raised`와 `straps`는 사람이 무늬 그림에서 자리를 읽어 적은 값이고, 저절로 만드는 옷에는 아직 나오지 않는다.

## 저절로 찾는 것

목 폭, 앞쪽 목선, 세운 목, 목 띠, 소매, 밑단 띠, 밑단 모양, 옆선, 무늬의 실제 크기.
처음 넣은 5벌 가운데 1531만 목 띠 폭(`fix.neckBand`)을 사람이 적었고, 나머지 4벌은 고친 점 없이 만들었다(2026-12-25).

## 한계

- 무늬는 사이즈가 달라도 실제 cm 그대로 보인다. 사진 속 옷(`photoSize`)보다 큰 사이즈의 바깥쪽 옷감은 이어 붙여 짐작으로 채운다. 등 가운데의 큰 그림이 작은 사이즈에 다 들어가지 않으면 그때만 줄인다.
- 등판 사진만 있으면 배 쪽은 등판의 옷감을 이어 붙여 짐작으로 채운다. 배 쪽의 단추, 지퍼, 주머니는 나오지 않는다. 옆모습 사진 한 장이면 안 보이는 쪽도 짐작이다.
- AI에게 긴 선을 그리게 하지 않는다. gemini-3.5-flash-lite로 재니 좌표의 가로세로를 자주 뒤집었고, 바로잡아도 정답과 등 68%, 배 51%만 겹쳤다(2026-12-28). 점만 묻고 그대로 이으면 등 86%, 배 73%, 옆 41%였다. 그래서 네모와 윤곽을 먼저 믿고, 점은 그것과 맞을 때만 쓴다(`src/settle.py`). 네모의 가로세로도 가끔 뒤집어 답해서 윤곽과 견줘 바로잡는다. 프롬프트나 모델을 바꾸면 `backend/app/product_models/measure.py`로 다시 잰다. 이 서버를 켜 두어야 한다.
- 저절로 만들 때 사이즈표가 옷 치수가 아니라 맞는 강아지의 몸 치수면, 가슴에 3cm를 더해 옷 치수로 본다. 3cm는 짐작이다.
- 저절로 만들 때는 판초를 만들지 못한다. 어깨가 끈으로만 이어진 옷은 어깨가 거칠게 나온다.
- 신발, 모자·스카프 같은 소품, 한복의 틀은 없다.
- 모자는 쓰지 않고 뒤로 넘긴 모습만 있다. 판초에는 부품과 옷감의 결을 붙이지 못한다.
- 사이즈표에 소매 길이가 없으면 종류의 보통 비율(`kinds.js`의 `usual`)로 짐작한다.
- 배경과 옷의 색이 거의 같거나 옷이 접혀 있으면 윤곽을 잘못 찾을 수 있다.

## 파일

| 위치 | 하는 일 |
| --- | --- |
| `src/make_item.py` | 실행하는 파일 |
| `src/photo.py` | 배경에서 옷만 떼기 |
| `src/tube_points.py`, `src/tube_texture.py` | 조끼·티셔츠의 점 찾기, 무늬 펴기 |
| `src/quilt.py` | 배 쪽 옷감 이어 붙이기 |
| `src/widen.py` | 가장 큰 사이즈까지 닿게 무늬 그림의 옆과 아래를 넓히기 |
| `src/poncho.py` | 판초의 점 찾기, 무늬 펴기 |
| `src/server.py` | 저절로 만들 때 백엔드가 부르는 서버 |
| `src/panels.py` | 긴 상세 사진을 조각으로 나누고 번호 붙이기 |
| `src/make_product.py` | 고른 사진과 AI가 읽은 값으로 색상마다 옷 만들기 |
| `src/views.py`, `src/places.py`, `src/landmarks.py` | AI에게 보여 줄 사진 만들기, AI가 짚은 점과 네모로 옷의 선과 조각 자리 정하기 |
| `src/settle.py`, `src/settle_belly.py`, `src/settle_side.py`, `src/silhouette.py` | AI가 짚은 점을 네모와 사진 속 옷의 윤곽에 맞춰 바로잡기 |
| `src/doubt.py` | 찾은 몸판이 옷처럼 안 생겼으면 멈추기 |
| `src/cutout.py`, `src/outline.py`, `src/snap.py` | 옷 자리 찾기, AI가 짚은 점을 실제 가장자리와 솔기에 맞추기 |
| `src/parts.py`, `src/folded_hood.py` | 종류와 부품을 3D 값으로 바꾸기, 접힌 모자에서 옷감 떼기 |
| `src/pieces.py` | 날개·방울·가방처럼 튀어나온 조각, 지퍼, 단추, 끈을 부품으로 바꾸고 밑의 그림 지우기 |
| `src/two_sides.py`, `src/side_view.py`, `src/surface.py` | 등·배 사진이나 옆모습 사진을 몸통에 감는 무늬 그림으로 펴기 |
| `src/cover.py`, `src/motifs.py`, `src/stripes.py` | 소매나 구멍에 가린 자리 채우기, 한 번만 나오는 그림 찾기, 가로줄 맞추기 |
| `src/same_shape.py`, `src/dye.py` | 다른 색 사진에서 같은 자리 찾기, 다른 색의 배 쪽 사진을 물들이기 |
| `src/make_sample.py`, `samples/kinds.json` | 종류별 견본 만들기 |
| `products/` | 상품마다 사람이 적은 값 |
| `frontend/public/product-clothes/` | 사이트에서 파는 옷의 3D 자료 |
| `frontend/public/dress-test/` | 만들어진 자료. 상품마다 폴더 하나이고, 출처는 `source.txt`에 있다. 시험이 끝나면 폴더째 지운다 |
