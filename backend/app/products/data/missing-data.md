# 개발용 상품 초기 데이터

products.json에 dev ff1a448 기준 상품 18개와 옵션 40개를 통합했다. 모야펫 꽃무늬 조끼는 [펫프렌즈 판매가](https://m.pet-friends.co.kr/product/detail/376722) 11,900원을 반영했다. 방한 패딩 A는 지정가 99,999원이다.

## 로컬 DB 초기 적재

backend에서 로컬 DB 연결을 확인하고 아래 순서로 실행한다.

```sh
uv run alembic upgrade head
uv run python -m app.codes.seed
uv run python -m app.products.seed
uv run python -m app.products.aliases
uv run python -m app.products.refresh_snack_ingredients
```

기존 상품 UUID는 옵션까지 통째로 건너뛴다. 기존 데이터 수정이나 누락된 옵션 복구에는 사용하지 않는다. 새 상품은 한 트랜잭션으로 저장한다.

sourceImagePath는 frontend/public 기준 로컬 경로다. 대표 키는 products/{productId}/main.{확장자}로 생성한다. 현재 18개는 모두 PNG다. 실제 S3 업로드는 보류하며 업로드 전에는 sourceImagePath로 원본을 찾는다. 기존 UUID는 재실행해도 키가 바뀌지 않으므로 이전 키를 쓰는 DB는 별도 보정이 필요하다.

## 데모 스토어 연결 (선택)

로컬 시연 DB에서 위 상품 적재를 마친 뒤 backend에서 실행한다.

```sh
uv run python -m app.seller.seed
uv run python -m app.seller.link_demo_products
```

첫 명령은 기존 판매자센터 데모 계정·상품 4개와 시연 데이터를 준비한다.
이미 데모 스토어가 있으면 두 번째 명령만 실행해도 된다.
두 번째 명령은 초기 UUID 18개 중 아직 연결되지 않은 상품만 판매 중으로 연결한다.
기본 두 시드 기준 판매자 관리 상품은 22개다. 구매자에게는 심사 중인 상품이 숨겨지고
재고가 없는 상품은 품절로 표시된다. 검색 키워드는 빈 목록으로 시작한다.

스토어 또는 상품이 없거나 다른 스토어 소유인 상품이 있으면 전체 연결을 중단한다.
원인을 확인한 뒤 재실행하면 같은 스토어에 이미 연결된 상품의 설정은 유지된다.

## 초기값과 연결 규칙

- description에는 글 또는 사진을 표시 순서대로 1개 이상 넣는다. 글은 최대 20개, 상세 이미지는 대표 사진과 별도로 최대 10장이다.
- 상세 사진은 `{"type":"image","s3Key":"products/{productId}/detail/{imageId}.webp"}` 형태다. 같은 상품의 UUID를 사용한다. DB에는 s3_key로 저장한다.
- JPEG, PNG, WebP를 허용한다. 장당 잠정 10MB(10,000,000바이트)이며 시드는 로컬에서 찾을 수 있는 대표 원본의 크기를 확인한다. 업로드 단계에서 대표·상세 모두 실제 파일 형식과 용량을 검사해야 한다.

- productId는 products.id에 사용할 고정 UUID다. sourceProductId와 sourceImagePath는 기존 프론트 매핑에만 사용한다.
- 옵션 추가금은 전부 0원이다. 닥터뉴토 연어 45g은 0개, 하네스 겸용 패딩 조끼 S는 1개, 나머지 38개 옵션은 각각 10개다. 재실행 시 기존 재고를 초기화하지 않는다.
- 모든 옵션에 sizeLabel을 명시한다. 치수표가 있으면 같은 상품의 사이즈명(예: M)을, 없으면 null을 넣는다. 베이지 / M과 블랙 / M은 같은 M 행을 참조할 수 있다. 옵션명은 연결에 사용하지 않는다. 사이즈와 옵션 ID는 저장 시 생성하고 sortOrder는 0부터 시작한다.
- 신발은 clothes, H형 하네스와 이동가방은 outdoor로 분류했다. S/M/L은 개발용 선택지다.

## 기존 DB의 의류 4종 치수 보완

이미 상품을 적재했다면 backend에서 `uv run python -m app.products.backfill_sizes`를 실행한다.
스노우팝, 올인원 후리스, 모야펫 조끼, 도그웨그 조끼의 S/M/L 치수(cm)와 기존 옵션을 연결한다.
- 도그아이 넥워머패딩은 가슴 범위가 옷의 조절 범위인지 권장 신체 치수인지 판매자에게 확인할 때까지 실측 연결을 보류한다. S/M/L 구매 옵션은 유지한다.
- 모야펫·도그웨그의 목둘레와 신축성은 미확인으로 둔다. 기존 DB에 입력된 값은 유지한다.
- 도그웨그 가슴 단면 16/18/20cm는 둘레 32/36/40cm로 환산해 저장했다. 시드에서 다시 환산하지 않는다.
기존 값과 충돌하거나 옵션이 누락·중복되면 전체 작업을 취소한다. 신규 DB는 일반 시드로 충분하다.

## 간식 3종 원료 갱신 (#8)

신규 DB는 위 초기 적재 순서에 포함되어 있다. 기존 로컬 DB는 backend에서 다음 명령만 실행한다.

```sh
uv run python -m app.codes.seed
uv run python -m app.products.aliases
uv run python -m app.products.refresh_snack_ingredients
```

마지막 명령은 아래 세 상품의 고정 UUID만 조회하고 원문과 판정 행을 함께 갱신한다.
빈 데이터와 기존 예시를 교체하고 이미 일치하는 데이터는 건너뛴다.
수동 수정 등으로 원문이나 개별 원료가 예상과 다르면 전체 갱신을 취소한다. 해당 상품의 실제 저장값을 먼저 확인한다.
최초 실행 후 다시 실행하면 `간식 원료 0개 갱신, 3개 유지`가 출력된다. DB 초기화나 스키마 변경은 없다.
#286에서 세 상품의 예시 표시가 사라지므로 기존 예시가 남은 DB를 사용자에게 노출하기 전에 갱신한다.

- [닥터뉴토](https://lifet.co.kr/store/product/detail?productCode=P01614) 사용 원료에 연어와 유산균배양건조물이 있다. 전성분 여부는 미확인이다.
- [더리얼](https://m.pet-friends.co.kr/product/detail/231657)은 연어 외 원료를 확인하지 못했다.
- 페네핏은 [팀 협의 기록](https://app.notion.com/p/4433b4e1462a80488ee4e138163be71d)의 닭가슴살 100%를 적용했다.
- 전성분이 확인되지 않은 두 상품에 붙인 ‘기타 원료 미기재’는 누락 표시다. 코드가 없는 항목은 기존 판정 규칙에 따라 처리한다.

## 로컬 알레르기 판정용 예시 (선택)

위 갱신까지 마친 로컬 Compose DB에서 다음 순서로 실행한다. 운영·공유 DB에서는 실행하지 않는다.

```sh
uv run python -m app.products.seed_example_ingredients
uv run python -m app.products.aliases
uv run python -m app.products.read_ingredients
```

기존 자체 분석기를 사용했다면 먼저 `uv run python -m app.codes.seed`로 새 공통코드를 반영한다.
예시 시드가 0개를 추가해도 별칭 등록과 재분석은 필요하다. DB 초기화는 필요 없다.
**주의** 마지막 명령은 원문이 있는 모든 상품의 개별 원료를 상품별로 교체한다.
다른 상품을 유지해야 하면 전체 명령 대신 대상 UUID에만 `app.products.service.save_ingredients`를 호출한다.

- `example_ingredients.json`의 와이즈테일·뽀시래기·조공만 예시 원료로 표시한다. 프론트의 `productInfo.ts`와 같은 상품을 가리킨다.
- 예시 시드는 원문과 개별 원료가 모두 비어 있는 대상의 원문만 채운다. #196 분석기가 비율을 포함한 이름을 보존하고 미등록 코드는 NULL로 둔다. 미확인을 안전으로 판정하지 않는다.
- 실제 원료를 확보하면 원문과 개별 행을 함께 검증·교체해야 한다. 재실행으로 기존 값이 바뀌지 않는다.

## 검증 전까지 비워 둔 정보

신규 상품은 rawIngredients에 확인된 원료 원문을 입력한다. 생략하거나 null로 두면 DB에 NULL로 저장한다. 기존 상품은 JSON을 수정하고 시드를 다시 실행해도 원문이 바뀌지 않는다.

- 치수표가 없으면 `sizes: []`로 유지한다. 치수 행은 옷 실측(garment)으로 취급한다. 기존 2개 상품의 치수는 개발용 예시이며 실제 판매 전 확인해야 한다.
- 일반 의류는 sizeLabel, neckCm, chestCm, backCm을 입력한다. 판초는 상품에 `isPoncho: true`를 명시하면 가슴둘레를 생략할 수 있다. 소매 길이, 판초 폭, 신축성은 선택값이다.
- 버클 등으로 조절되는 부위만 치수 행의 adjustableParts에 표시한다. 예를 들어 `"adjustableParts": ["chest"], "chestMinCm": 33, "chestCm": 38`은 옷 자체의 조절 범위다. neck과 back도 같은 방식이다. 신축 범위와 권장 신체 치수는 입력하지 않는다. isPoncho와 adjustableParts는 시드 검증에만 쓰고 DB에 저장하지 않는다.
- 사료·간식 3개의 예시 원료는 일반 시드에서 제외한다. 아래 주원료 후보와 로컬 예시는 실제 성분을 보장하지 않는다.
- description은 productInfo.ts와 조끼 상세 화면의 개발용 문구다. 판매자 확인 전 실제 사양으로 취급하지 않는다. 판매자 스토어와 판매 상태도 지정하지 않았다.
- frontend/src/entities/product의 shopProducts.ts, catalog.ts, agentSamples.ts를 합쳤다. 예시 치수는 VestInfo.tsx와 size-check/api.ts에서 가져왔다. 별도 3D 테스트 의류 5개는 판매 목록에서 제외했다.

## 상품별 추가 확인

| 기존 ID | 상품명 | 확인할 내용 |
| --- | --- | --- |
| harness-padding-vest | 하네스 겸용 패딩 조끼 | 예시 치수 3행 검증 · S/M/L 실제 판매 여부 |
| prod-baileypet-snowpop | 베일리펫 스노우팝 코튼블루 | S/M/L 실측 반영 · 신축성 없음 |
| prod-pposiraegi-cube | 뽀시래기 동결건조 큐브 트릿 | 전체 원료 원문 없음 · 주원료 미확인 · 단일 옵션 확인 |
| prod-jogong-goatmilk | 조공 산양유 좋아해 15g×4p | 전체 원료 원문 없음 · 주원료 후보 산양유 |
| prod-moyapet-vest | 모야펫 꽃무늬 코튼 누빔 조끼 | 목둘레·신축성 미확인 · S/M/L 실제 판매 여부 |
| prod-dogwag-tweed | 도그웨그 트위드 하네스 조끼 | 목둘레·신축성 미확인 · S/M/L 실제 판매 여부 |
| prod-dogi-mustang | 도그아이 스웨이드 무스탕 패딩 | 예시 치수 3행 검증 · S/M/L 실제 판매 여부 |
| prod-petbeo-harness | 펫베오 워크윗 H형 하네스 | 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-wisetail-food | 와이즈테일 오븐베이크 독 1.3kg | 전체 원료 원문 없음 · 주원료 후보 닭고기 |
| prod-drnuto-salmon | 닥터뉴토 프레시케어 트릿 순살 연어 45g | 연어, 유산균배양건조물, 기타 원료 미기재 · 개발용 품절 |
| prod-thereal-salmon | 더리얼 필렛 연어 20g | 연어, 기타 원료 미기재 |
| prod-snow-shoes | 눈길 미끄럼 방지 강아지 신발 | clothes 확정 · 신발은 의류 치수 판정 제외 필요 · 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-padding-b | 방한 패딩 B | 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-padding-a | 방한 패딩 A | 지정가 99,999원 · 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-fleece-allinone | 슈퍼펫 겨울 올인원 후리스 | S/M/L 실측 반영 · 신축성 있음 |
| prod-gatigati-bag | 가티가티 파노라마 이동가방 | 단일 옵션 확인 |
| prod-dogi-neckwarmer | 도그아이 넥워머패딩 카키 | 가슴 범위 의미 확인 필요 · S/M/L 실제 판매 여부 |
| prod-penefit-chicken | 페네핏 뽀각뽀각 치킨 트릿 70g | 닭가슴살 100% |
