# 백엔드 규칙

실행 방법은 최상위 `README.md`에 있다. 아래 명령은 모두 `backend/`에서 실행한다.

## 폴더 역할

- `app/<기능>/`: 기능별 코드. `router.py`(주소), `schemas.py`(요청·응답 형식), `models.py`(테이블), `service.py`(계산·처리)로 나눈다. 필요한 파일만 만든다.
- `app/core/`: 설정, DB 연결 등 모든 기능이 쓰는 코드. 기능 코드를 가져다 쓰지 않는다.
- `migrations/versions/`: Alembic이 만든 테이블 변경 파일.
- 새 라우터는 `app/main.py`에 `prefix="/api"`로 등록한다. `models.py`는 자동으로 등록된다.
- 새로 만들기 전에 `app/core/`와 관련 기능 폴더를 먼저 찾아본다. 한쪽만 고치면 버그가 되는 코드만 두 번째로 쓸 때 `app/core/`로 옮기고, 모양만 비슷하면 그대로 둔다.

## API 형식

- 주소는 `/api/`로 시작한다. 서버 상태 확인용 `/ready`만 예외다.
- 요청·응답 스키마는 `app.core.schemas.ApiModel`을 상속한다. Python은 `weight_kg`, JSON은 `weightKg`가 된다.
- 에러는 `HTTPException`으로 보낸다. 응답은 `{"detail": ...}` 형식이다.

## DB

- DB를 쓰는 라우터 함수와 의존성은 `def`로 만들고 `DbSession`을 받는다. `async def` 안에서 DB를 부르면 서버 전체가 멈춘다.
- 저장은 `service.py`에서 `db.commit()`까지 한다. 빼먹으면 에러 없이 저장되지 않는다.
- AI 호출은 `async def`로 한다. 이 라우터에는 `DbSession`도, `DbSession`을 받는 의존성도 쓰지 않는다. AI 응답을 기다리는 내내 DB 커넥션을 붙잡아, 동시 요청 10개면 다른 API까지 막힌다.
  - 필요한 데이터는 `def` 의존성에서 `with Session(engine) as db:`로 읽고, `with` 안에서 스키마로 바꿔 반환한다. 테이블 객체를 그대로 반환하면 세션이 닫힌 뒤 에러가 날 수 있다.
- 기본 키는 `uuid4`로 만든 UUID다: `id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)`
- `CheckConstraint`에는 `name`을 꼭 적는다.
- 카테고리와 원료 코드(`category`, `ingredient_code`)는 DB가 검사하지 않는다. 저장하기 전에 `common_codes`에 있는 값인지 `service.py`에서 확인한다.
- 옵션의 `size_id`와 주문한 상품의 `option_id`가 같은 상품의 것인지 DB는 검사하지 않는다. 저장하기 전에 `product_id`가 같은지 `service.py`에서 확인한다.
- `ingredient_aliases.alias`는 저장할 때와 찾을 때 모두 같은 함수로 정리한다: 유니코드 NFC, 비율(`30%`)과 모든 공백 제거, 영어 소문자. 예: `닭 고기` → `닭고기`, `Chicken 30%` → `chicken`
- 사이즈 판정, 알레르기 판정, 추천 결과는 저장하지 않고 계산한다.
- 후기 요약의 강아지 수(`sample_count`, 3마리 이상 기준)는 `pet_id`가 같은 후기를 한 마리로 센다. `pet_id`가 없는 후기(모아 온 후기 등)는 후기 하나를 한 마리로 센다.

## 마이그레이션

- 테이블은 최상위 `AGENTS.md`의 "공통 DB" 규칙대로 승인받은 뒤에만 고친다. 다른 사람 테이블이면 담당자의 확인도 받는다.
- 모델을 고쳤으면 `uv run alembic revision --autogenerate -m "add pets"`로 변경 파일을 만들고, 내용을 읽어 확인한 뒤 함께 커밋한다. 이름을 바꾼 칸은 삭제 후 추가로 만들어질 수 있어 데이터가 사라진다.
- dev에 합쳐진 변경 파일은 고치지 않고 새로 만든다.
- `Multiple head revisions` 에러가 나면 나중에 합치는 사람이 고친다. 자기 변경을 `uv run alembic downgrade`로 되돌리고 자기 파일을 지운 뒤, 최신 dev를 받아 `upgrade head` 하고 다시 만든다.

## 패키지

- 설치는 `uv sync`로 한다. 추가는 승인받은 뒤 `uv add <이름>`으로 하고 `uv.lock`도 커밋한다.

## 끝내기 전 확인

- `uv run ruff check .`, `uv run alembic check`, `uv run pytest`를 통과시키고 결과를 알린다.
