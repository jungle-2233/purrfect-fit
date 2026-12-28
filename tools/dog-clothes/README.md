# 상품 사진으로 3D 옷 자료 만들기

펼친 옷 사진 1장과 사이즈표로, `/pet-agent`의 3D 강아지가 입을 옷 자료를 만든다. 사이트 빌드에는 들어가지 않는다.
옷 모양은 여기서 만들지 않는다. 여기서는 무늬 그림과 숫자만 만들고, 모양은 옷을 누를 때 화면 코드(`frontend/src/components/dog-3d/clothes/`)가 강아지 치수와 사이즈표로 계산한다.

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
| `hood` 모자 | `depthCm` 깊이(안 적으면 등 길이의 0.36배), `thickMm` 두께(얇으면 주저앉는다), `color` 몸판과 다른 색일 때, `rimColor` 입구 색, `cordColor` 끈 색, `ears` 귀(`shape`는 `round`, `pointed`, `long`) |
| `lapel` 카라 | `leafCm` 길이, `pointCm` 뾰족한 정도, `open` 벌어지는 쪽(`front`, `back`), `fluffy` 양털, `color` |
| `skirt` 치맛단 | `lengthCm` 길이, `full` 풍성한 정도, `color`, `lace` 레이스 |
| `pockets` 주머니 | `atCm`, `widthCm`, `heightCm`, `flapCm` 덮개, `color` |
| `buttons` 단추 | `atCm`, `widthCm`, `color` |
| `zipper` 지퍼 | `fromCm`, `toCm`, `tapeColor`, `metalColor` |
| `ring` 하네스 고리 | `atCm`, `widthCm`, `metalColor`, `leatherColor` |
| `straps` 끈과 버클 | 끈마다 `on`(`back`, `belly`), `atCm`, `turnDeg` 방향, `widthCm`, `lengthCm`, `color`, `buckles`(`kind`는 눌러 푸는 `release`, 길이 조절 고리 `slide`) |
| `velcro` 벨크로 덮개 | 덮개마다 `on`, `atCm`, `turnDeg`, `lengthCm`, `widthCm`, `color`, `loopCm` 덮개 밖으로 보이는 벨크로 |
| `lining` 털 안감 | `color`, `mm` 털 길이, `curl`, 겉으로 넘어온 폭 `neckCm`·`armCm`·`hemCm`(0이면 안쪽 털만 보인다), `lines` 솔기에 드러난 털 줄 |
| `frill` 프릴 | `edge` 자리(`strap` 어깨끈, `neck` 목둘레), `lengthCm`, `full`, `color`, `lace` |
| `cords` 조임끈 | `at` 다는 자리(`neck`, `cuff`, `hem`), `color` 끈과 스토퍼 색, `metalColor` 구멍 색 |

`straps`, `velcro`, `lining`, `frill`의 나머지 값은 `clothes/`의 `buckle.js`, `velcro.js`, `lining.js`, `frill.js` 위쪽 설명에 있다.

사진에 이미 찍힌 단추나 주머니와 겹치면 `null`로 빼거나 자리를 사진에 맞춘다.

### 종류별 견본

`frontend/public/dress-test/kind-*`는 상품이 아니라 종류마다 하나씩 만든 견본이다. **무늬, 색, 사이즈표는 모두 가상이다.** 색과 무늬는 `samples/kinds.json`에 적는다.

```bash
uv run python src/make_sample.py samples/kinds.json ../../frontend/public/dress-test
```

작은 사진(`thumb.webp`)은 이 명령이 만들지 않는다. 3D로 입힌 모습을 찍어 넣었다.

## 사이트에서 파는 옷

`frontend/public/product-clothes/`에는 사이트에 있는 상품의 3D 옷이 색상마다 한 폴더씩 있다. 내 옷장의 "입혀보기"가 이 자료를 읽는다. `index.json`에 상품 UUID별로 폴더, 색 이름, 색상 버튼에 칠할 색을 적는다. 여기에 없는 상품은 "아직 3D로 준비되지 않았어요"라고 나온다.

치수는 상품 상세의 사이즈표로 적었다. 사이즈표가 없는 방한 패딩 A·B는 가상 치수이고 `item.json`에 `"sizesGuessed": true`가 있다. 입은 모습을 보여 주는 데만 쓰고, 사이즈가 맞는지는 이 자료로 판정하지 않는다.

## 저절로 찾는 것

목 폭, 앞쪽 목선, 세운 목, 목 띠, 소매, 밑단 띠, 밑단 모양, 옆선, 무늬의 실제 크기.
처음 넣은 5벌 가운데 1531만 목 띠 폭(`fix.neckBand`)을 사람이 적었고, 나머지 4벌은 고친 점 없이 만들었다(2026-12-25).

## 한계

- 무늬는 사이즈가 달라도 실제 cm 그대로 보인다. 사진 속 옷(`photoSize`)보다 큰 사이즈의 바깥쪽 옷감은 이어 붙여 짐작으로 채운다. 등 가운데의 큰 그림이 작은 사이즈에 다 들어가지 않으면 그때만 줄인다.
- 등판 사진만 있으면 배 쪽은 등판의 옷감을 이어 붙여 짐작으로 채운다. 배 쪽의 단추, 지퍼, 주머니는 나오지 않는다. 아래 "사이트에서 파는 옷"은 배 쪽 사진까지 써서 만든 것이고, 그 도구는 아직 이 폴더에 없다.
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
| `src/make_sample.py`, `samples/kinds.json` | 종류별 견본 만들기 |
| `products/` | 상품마다 사람이 적은 값 |
| `frontend/public/product-clothes/` | 사이트에서 파는 옷의 3D 자료 |
| `frontend/public/dress-test/` | 만들어진 자료. 상품마다 폴더 하나이고, 출처는 `source.txt`에 있다. 시험이 끝나면 폴더째 지운다 |
