# 개발용 상품 초기 데이터

products.json에 dev ff1a448 기준 상품 18개와 옵션 40개를 통합했다. 모야펫 꽃무늬 조끼와 방한 패딩 A는 지정가 99,999원이다.

## 적재 전 필수 작업

18개 모두 S3 업로드를 보류했다. sourceImagePath는 frontend/public 기준 경로다. 업로드 후 실제 객체 키를 필수 컬럼 products.s3_key에 연결해야 한다. 로컬 경로나 빈 문자열을 그대로 저장하지 않는다.

## 초기값과 연결 규칙

- productId는 products.id에 사용할 고정 UUID다. sourceProductId와 sourceImagePath는 기존 프론트 매핑에만 사용한다.
- 옵션 추가금은 전부 0원이다. 닥터뉴토 연어 45g은 0개, 하네스 겸용 패딩 조끼 S는 1개, 나머지 38개 옵션은 각각 10개다. 재실행 시 기존 재고를 초기화하지 않는다.
- 사이즈와 옵션 ID는 저장 시 생성한다. 같은 상품 안에서 옵션명과 sizeLabel이 일치할 때만 size_id를 연결한다. sortOrder는 0부터 시작한다.
- 신발은 clothes, H형 하네스와 이동가방은 outdoor로 분류했다. S/M/L은 개발용 선택지다.

## 검증 전까지 비워 둔 정보

- sizes가 빈 배열이면 확인된 치수표가 없다는 뜻이다. 옷의 신축성, 치수 기준, 범위 최소값, 소매 길이와 판초 폭은 미확인이다. rawMaterials는 하네스 겸용 패딩 조끼에만 있다.
- 사료·간식 6개의 exampleIngredients.ts는 임의로 만든 예시라 제외했다. 원본 포장지 확인 후 rawIngredients와 개별 원료를 등록한다. 아래 주원료 후보는 전체 성분을 보장하지 않는다.
- description은 productInfo.ts와 조끼 상세 화면의 개발용 문구다. 판매자 확인 전 실제 사양으로 취급하지 않는다. 판매자 스토어와 판매 상태도 지정하지 않았다.
- frontend/src/entities/product의 shopProducts.ts, catalog.ts, agentSamples.ts를 합쳤다. 예시 치수는 VestInfo.tsx와 size-check/api.ts에서 가져왔다. 별도 3D 테스트 의류 5개는 판매 목록에서 제외했다.

## 상품별 추가 확인

| 기존 ID | 상품명 | 확인할 내용 |
| --- | --- | --- |
| harness-padding-vest | 하네스 겸용 패딩 조끼 | 예시 치수 3행 검증 · S/M/L 실제 판매 여부 |
| prod-baileypet-snowpop | 베일리펫 스노우팝 코튼블루 | 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-pposiraegi-cube | 뽀시래기 동결건조 큐브 트릿 | 전체 원료 원문 없음 · 주원료 미확인 · 단일 옵션 확인 |
| prod-jogong-goatmilk | 조공 산양유 좋아해 15g×4p | 전체 원료 원문 없음 · 주원료 후보 산양유 |
| prod-moyapet-vest | 모야펫 꽃무늬 코튼 누빔 조끼 | 지정가 99,999원 · 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-dogwag-tweed | 도그웨그 트위드 하네스 조끼 | 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-dogi-mustang | 도그아이 스웨이드 무스탕 패딩 | 예시 치수 3행 검증 · S/M/L 실제 판매 여부 |
| prod-petbeo-harness | 펫베오 워크윗 H형 하네스 | 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-wisetail-food | 와이즈테일 오븐베이크 독 1.3kg | 전체 원료 원문 없음 · 주원료 후보 닭고기 |
| prod-drnuto-salmon | 닥터뉴토 프레시케어 트릿 순살 연어 45g | 전체 원료 원문 없음 · 주원료 후보 연어 · 개발용 품절 |
| prod-thereal-salmon | 더리얼 필렛 연어 20g | 전체 원료 원문 없음 · 주원료 후보 연어 |
| prod-snow-shoes | 눈길 미끄럼 방지 강아지 신발 | clothes 확정 · 신발은 의류 치수 판정 제외 필요 · 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-padding-b | 방한 패딩 B | 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-padding-a | 방한 패딩 A | 지정가 99,999원 · 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-fleece-allinone | 슈퍼펫 겨울 올인원 후리스 | 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-gatigati-bag | 가티가티 파노라마 이동가방 | 단일 옵션 확인 |
| prod-dogi-neckwarmer | 도그아이 넥워머패딩 카키 | 치수표 없음 · S/M/L 실제 판매 여부 |
| prod-penefit-chicken | 페네핏 뽀각뽀각 치킨 트릿 70g | 전체 원료 원문 없음 · 주원료 후보 닭 |
