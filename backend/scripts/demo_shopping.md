# 쇼핑 데모 재현하기

기본값은 전용 로컬 PostgreSQL이다. 시연용 상품의 원료와 이미지는 예시다.

## 공유 DB에서 실행할 때

공유 DB에서는 지정된 의류 2개만 재사용하고 최초 실행 시 성견용 사료 4개를 전용 UUID로 추가한다. 기존 사료는 검색하거나 수정하지 않는다. 모의 실행 결과에서 **재사용 2개**, **신규 4개**를 확인한다. 반복 실행 시 중복 적재하지 않는다.

| 상품 | 처리 방식 |
|---|---|
| 와이즈테일 치킨 성견용 | 신규 1.3kg, 닭고기 45% 표기와 닭 포함 판정 |
| 치킨과 현미 성견용 | 신규 1kg 27,000원, 닭고기 50% 표기와 닭 포함 판정 |
| 무스탕 패딩 | 기존 16,900원, M 판정 변화와 L 가슴 여유 8cm |
| 하네스 조끼 | 기존 39,000원, M 판정 변화 |
| 연어와 고구마 성견용 | 신규 1kg 28,000원, 닭 알레르기 안전 판정 |
| 데일리 프로틴 성견용 | 신규 1kg 25,000원, 동물성 단백질 표기와 확인 필요 판정 |

품절 원상품은 와이즈테일이다. 대체 후보는 치킨과 현미(제외), 데일리 프로틴(확인 필요), 연어와 고구마(추천)다. 이 구분은 콩이에 닭 알레르기를 등록한 상태의 원료 판정을 기준으로 한다.

무스탕은 옵션에 연결된 치수표로 M과 L을 구분한다. 색상 전환 후에도 같은 방식으로 판정한다. 과거 구매 이력을 새로 만들 때는 활성 L 중 재고가 있는 옵션을 우선하고, 표시 순서와 옵션 ID 순으로 하나를 선택해 실제 이름과 ID를 저장한다. 전환 전에 생성한 L 주문은 기존 옵션이 비활성화돼도 그대로 유지한다.

두 의류 모두 가슴둘레 40→38cm에서 M이 애매→맞음으로 바뀌어야 한다. 의류가 누락되거나 조건이 맞지 않으면 복제 없이 중단한다. 상품명·브랜드·태그에서 고양이용 표시를 감지하거나 원료 판정이 맞지 않으면 저장하지 않는다. 빈 로컬 전용 DB에서는 의류도 함께 생성한다.

**주의** 새 상품은 일반 사용자도 목록·추천에서 보거나 주문할 수 있다. 공개가 허용되지 않는 환경에서는 아래 로컬 절차를 사용한다. 초기화 후에도 상품은 남는다. 실제 결제 시 재사용 상품도 재고가 차감되며 초기화는 시연 주문에서 차감한 수량만 돌려놓는다.

기존 서비스의 데이터베이스 연결 설정을 그대로 사용한다. 아래 로컬 DB 설정이나 마이그레이션 명령은 실행하지 않는다. 공통코드와 원료 사전이 이미 준비된 환경이 필요하다. 시연 전 실제 원료 판정과 이미지 경로를 확인한다.

backend 폴더에서 전용 계정 `kong-shopping-demo@purrfect.test`의 새 비밀번호를 비밀 관리 도구로 환경변수 `SHOPPING_DEMO_PASSWORD`에 주입한다(16~128자). 명령줄이나 저장소에 비밀번호를 적지 않는다. 기존 계정이나 상품 ID가 겹치면 중단한다.

```powershell
$target = '호스트:포트/DB명'
.\.venv\Scripts\python.exe -m scripts.demo_shopping seed --shared-target $target
```

대상과 모의 실행 결과를 확인하고 상품 공개가 가능한 경우에만 저장한다.

```powershell
.\.venv\Scripts\python.exe -m scripts.demo_shopping seed --shared-target $target --allow-visible-products --apply
Remove-Item Env:SHOPPING_DEMO_PASSWORD
```

다시 시연하기 전에 전용 계정 사용을 멈추고 다음 명령으로 변경 결과를 확인한 뒤 저장한다.

```powershell
.\.venv\Scripts\python.exe -m scripts.demo_shopping reset --shared-target $target
.\.venv\Scripts\python.exe -m scripts.demo_shopping reset --shared-target $target --apply
```

초기화 범위는 아래 로컬과 같다. 전용 계정의 다른 주문 또는 예상하지 않은 알레르기가 있으면 전체 작업을 롤백한다. 다른 계정의 주문은 같은 상품과 금액이라도 처리하지 않는다. 계정, 시연 상품, 과거 주문 두 건, 채팅 메시지는 유지한다.

## 전용 로컬 DB 첫 실행

프로젝트 루트에서 새 PowerShell을 열고 다음 명령을 실행한다. 컨테이너를 중지하면 데이터도 삭제된다.

```powershell
Set-Location backend
docker run --rm -d --name purrfect-shopping-demo -e POSTGRES_USER=purrfect -e POSTGRES_PASSWORD=purrfect -e POSTGRES_DB=purrfect_demo -p 127.0.0.1:55482:5432 postgres:17
docker exec purrfect-shopping-demo pg_isready -U purrfect -d purrfect_demo
```

`accepting connections`가 나올 때까지 마지막 명령을 반복한다. 아래 설정은 이 터미널에만 적용한다.

```powershell
$env:DATABASE_URL='postgresql+psycopg://purrfect:purrfect@127.0.0.1:55482/purrfect_demo'
$env:COOKIE_SECURE='false'
$env:READ_LABELS_PER_DAY='0'
$env:READ_SIZES_PER_DAY='0'
$env:DOG_CLOTHES_URL=''
$env:IMAGE_BASE_URL=''
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m scripts.demo_shopping seed
.\.venv\Scripts\python.exe -m scripts.demo_shopping seed --apply
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`--apply`를 생략하면 스크립트가 변경을 롤백한다. 로컬 API에 연결된 프론트에서 테스트 계정 자동 입력으로 로그인한다. 콩이는 가슴둘레 40cm, 알레르기 없음으로 시작한다. 지난달 와이즈테일 사료와 작년 무스탕 L 주문은 배송 완료 상태다. 재적재해도 중복 주문은 생기지 않는다.

## 품절 시연

시연 계정으로 데모용 와이즈테일 치킨 성견용 1.3kg을 한 개 담은 뒤 실행한다.
기존 판매 상품과 구분하려면 상품 ID가 `5b4e1281-9a46-4875-a379-c5d4f50f1d32`인지 확인한다.

```powershell
.\.venv\Scripts\python.exe -m scripts.demo_shopping sold-out
.\.venv\Scripts\python.exe -m scripts.demo_shopping sold-out --apply
```

공유 DB에서는 두 명령에 기존 `--shared-target $target`을 추가한다.
모의 실행은 재고와 복원 기록을 저장하지 않는다. 적용 후 콩이 화면에서 품절 안내를 확인한다.

`sold-out --apply`는 직전 재고와 변경 시각을 실행 사용자 홈의
`.purrfect-fit/demo-stock/<옵션 UUID>.json`에 저장한다. 이미 품절이면 기록을 유지한다.
같은 사용자와 저장소에서 `reset`을 실행한다. 컨테이너를 교체할 때는 이 폴더를 유지한다.
재고가 양수이면 현재 수량을 유지하고, 0인데 기록이 없거나 변경 시각이 다르면 초기화를 중단한다.
반복 전 브라우저에서 시연 계정의 장바구니를 비우고 품절 알림 이력도 초기화한다.

### 복원 기록 오류로 초기화가 중단되면

주문과 알레르기 정리도 함께 롤백된다. 먼저 같은 DB와 데모용 와이즈테일 1.3kg 옵션인지 확인한다.

1. 파일이 없으면 품절 처리에 사용한 PC·컨테이너의 같은 사용자 계정에서 다시 실행한다. 백업이 있다면 해당 옵션 UUID의 원본 파일을 위 경로에 복구한다.
2. 파일을 찾지 못하거나 변경 시각이 다르면 재고 담당자와 품절 직전 수량 및 이후 판매·재입고 내역을 확인한다. 파일 시각을 고치거나 수량을 추측하지 않는다. 담당자가 확인한 정상 재고가 양수라면 해당 데모 옵션만 그 수량으로 복구한다. 실제 품절이거나 수량이 불분명하면 초기화를 보류한다.
3. 같은 대상 설정으로 `reset`을 먼저 모의 실행한다. 오류가 없고 복원 결과가 맞으면 `reset --apply`를 실행한다. 이미 양수인 재고는 유지된다.

## 다음 시연 전

같은 창에서 Ctrl+C로 API를 중지한 뒤 실행한다.

```powershell
.\.venv\Scripts\python.exe -m scripts.demo_shopping reset
.\.venv\Scripts\python.exe -m scripts.demo_shopping reset --apply
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

초기화는 닭 알레르기 기록을 지우고 가슴둘레 40cm와 알레르기 없음 상태를 복원한다. pet_changes 테이블이 있으면 시연용 콩이 UUID의 변화 기록만 함께 지운다. 연어 사료 1kg과 조끼 M 각 1개를 함께 산 67,000원짜리 신규 주문만 삭제하고 재고를 돌려놓는다. 다른 주문이나 다른 알레르기가 있으면 중단한다. 브라우저 장바구니는 직접 비우고 새 대화를 시작한다. 시연이 끝나면 API를 중지하고 `docker stop purrfect-shopping-demo`를 실행한다.
