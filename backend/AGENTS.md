# 백엔드 규칙

실행 방법은 최상위 `README.md`에 있다. 아래 명령은 모두 `backend/`에서 실행한다.

## 폴더 역할

- `app/<기능>/`: 기능별 코드. `router.py`(주소), `schemas.py`(요청·응답 형식), `models.py`(테이블), `service.py`(계산·처리)로 나눈다. 필요한 파일만 만든다.
- `app/core/`: 설정, DB 연결 등 모든 기능이 쓰는 코드. 기능 코드를 가져다 쓰지 않는다.
- `migrations/versions/`: Alembic이 만든 테이블 변경 파일.
- 새 라우터는 `app/main.py`에 `prefix="/api"`로 등록한다. `models.py`는 자동으로 등록된다.

## API 형식

- 주소는 `/api/`로 시작한다. 서버 상태 확인용 `/ready`만 예외다.
- 요청·응답 스키마는 `app.core.schemas.ApiModel`을 상속한다. Python은 `weight_kg`, JSON은 `weightKg`가 된다.
- 에러는 `HTTPException`으로 보낸다. 응답은 `{"detail": ...}` 형식이다.

## DB

- DB를 쓰는 라우터 함수와 의존성은 `def`로 만들고 `DbSession`을 받는다. `async def` 안에서 DB를 부르면 서버 전체가 멈춘다.
- AI 호출은 `async def`로 한다. 필요한 DB 데이터는 `def` 의존성에서 먼저 읽어 넘긴다.
- 기본 키는 `uuid4`로 만든 UUID다: `id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)`
- `CheckConstraint`에는 `name`을 꼭 적는다.

## 마이그레이션

- 테이블은 담당자만 고친다. 다른 사람 테이블을 고쳐야 하면 먼저 물어본다.
- 모델을 고쳤으면 `uv run alembic revision --autogenerate -m "add pets"`로 변경 파일을 만들고, 내용을 읽어 확인한 뒤 함께 커밋한다. 이름을 바꾼 칸은 삭제 후 추가로 만들어질 수 있어 데이터가 사라진다.
- dev에 합쳐진 변경 파일은 고치지 않고 새로 만든다.
- `Multiple head revisions` 에러가 나면 나중에 합치는 사람이 고친다. 자기 변경을 `uv run alembic downgrade`로 되돌리고 자기 파일을 지운 뒤, 최신 dev를 받아 `upgrade head` 하고 다시 만든다.

## 패키지

- 설치는 `uv sync`로 한다. 추가는 승인받은 뒤 `uv add <이름>`으로 하고 `uv.lock`도 커밋한다.

## 끝내기 전 확인

- `uv run ruff check .`, `uv run alembic check`, `uv run pytest`를 통과시키고 결과를 알린다.
