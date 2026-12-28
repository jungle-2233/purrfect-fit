# 로컬 개발 명령어

저장소 최상위에서 실행한다. Windows PowerShell과 macOS·Linux에서 같은 명령을 쓴다.
Node.js 26(`.nvmrc`), npm, uv, 실행 중인 Docker Desktop 또는 Docker Compose가 필요하다.
추가 npm 패키지는 필요 없다. `node dev.mjs`로 전체 목록을 확인한다.

## 처음부터 PR까지

| 언제 | 한 번에 실행 | 처리 내용 |
| --- | --- | --- |
| 처음 내려받은 뒤 | `node dev.mjs setup` | 없는 환경 파일 생성, 의존성 설치, DB 준비, 공통코드·원료 사전·기본 상품·구매자 테스트 계정 등록 |
| 매일 개발 시작 | `node dev.mjs dev` | DB 준비 후 API와 화면을 동시에 실행 |
| 최신 dev를 직접 반영한 뒤 | `node dev.mjs sync` | 변경된 의존성 설치, DB 마이그레이션, 공통코드·원료 사전·신규 상품 반영 |
| PR 전 | `node dev.mjs check` | 백엔드 검사 후 프론트 검사 |
| 개발 종료 | Ctrl+C 후 `node dev.mjs stop` | 개발 서버 종료 후 DB 중지, 데이터 유지 |

각 명령 뒤에 `--dry-run`을 붙이면 파일 생성이나 외부 명령 실행 없이 순서만 출력한다.

```sh
node dev.mjs setup --dry-run
node dev.mjs setup
node dev.mjs dev
```

[쇼핑몰](http://localhost:3000)과 [API 상태](http://localhost:8000/ready)를 확인한다.
정상 응답은 `{"status":"ok"}`다. [Swagger](http://localhost:8000/docs)에서 API를 확인할 수 있다.
개발 서버 하나가 종료되면 함께 시작한 다른 서버도 종료한다. DB는 계속 실행된다.

- `setup`은 `frontend/.env.local`과 `backend/.env`가 없을 때만 각 폴더의 `.env.example`을 복사한다. 예시 파일에 추가된 설정은 직접 비교한다.
- `sync`는 Git 브랜치나 커밋을 변경하지 않는다. 먼저 팀 규칙에 맞춰 코드를 받는다.
- `setup`, `check`, `check-fe`는 항상 `npm ci`로 의존성을 다시 설치한다. 설치 전에 개발 서버를 종료한다.
- `sync`는 마지막으로 통합 명령에서 설치한 Node 버전, 운영체제, CPU 아키텍처, `package.json`, `package-lock.json`이 같고 직접 의존성과 npm 설치 기록이 있으면 `npm ci`를 건너뛴다. 설치 기록은 `frontend/node_modules/.purrfect-ci`에만 남는다. 기록이 없는 첫 실행에는 재설치한다.
- `check`와 개별 검사는 `npm test`에서만 셸의 `NEXT_PUBLIC_API_URL`을 제외하고, `pytest`에서만 `CORS_ORIGINS`를 `["http://localhost:3000"]`으로 지정한다. 개발 서버와 빌드는 기존 설정을 사용한다.
- DB를 사용하는 작업은 앱 설정에서 `localhost` 또는 `127.0.0.1`, 포트 5433, DB 이름 `purrfect`, 쿼리 옵션 없는 URL, `COOKIE_SECURE=false`를 확인한다. 셸 환경변수가 파일보다 우선한다.
- 여러 작업 폴더가 같은 로컬 DB를 공유할 수 있다. 마이그레이션과 시드 실행 전 다른 작업의 사용 여부를 확인한다. `stop`도 공유 DB를 중지한다.
- 실패한 단계에서 중단한다. 앞서 완료한 단계는 유지된다. 출력된 명령과 오류를 확인하고 원인을 해결한 뒤 다시 실행한다.

## 실행이 중단될 때

작업에 필요한 도구를 시작 전에 검사한다. Node 버전은 `node -v`와 `.nvmrc`를 비교하고, 도구를 찾을 수 없으면 같은 터미널에서 `npm --version`, `uv --version`, `docker compose version`을 확인한다. DB 연결 실패 시 Docker Desktop을 켜고 `backend`에서 `docker compose ps`로 상태를 확인한다.

설치 기록은 모든 하위 패키지의 무결성을 검사하지 않는다. 설치가 손상된 경우 `node dev.mjs check-fe`로 다시 설치하고 검사한다. 명령어 자체의 회귀 테스트는 최상위에서 `node --test dev.test.mjs`로 실행한다.

## 필요한 부분만 실행

| 명령 | 용도 |
| --- | --- |
| `node dev.mjs be` | DB와 FastAPI만 실행 |
| `node dev.mjs fe` | Next.js만 실행 |
| `node dev.mjs check-be` | uv 잠금 파일 동기화, Ruff, DB 준비, Alembic 적용·검사, pytest |
| `node dev.mjs check-fe` | npm ci, lint, test, build |
| `node dev.mjs demo` | 데모 판매자 데이터 생성, 미연결 초기 상품을 데모 스토어에 연결 |
| `node dev.mjs ingredients` | 공통코드와 원료 사전 갱신 후 원문이 있는 모든 상품 재분석 |
| `node dev.mjs examples` | 개발용 예시 원료를 추가하고 사전 갱신 및 전체 재분석 |

데이터 작업은 `setup` 또는 `sync`로 DB 구조를 준비한 뒤 실행한다.
기본 상품 시드는 기존 UUID를 건너뛴다. 기존 가격·재고·옵션을 갱신하지 않는다.
판매자 로그인 비밀번호를 설정하려면 `demo` 실행 전 셸에 `DEMO_SELLER_PASSWORD`를 지정한다.

**원료 분석 주의** — `ingredients`와 `examples`는 원문이 있는 상품의 개별 원료 분석 결과를 교체한다.
`examples`는 실제 원문이나 분석 결과가 없는 대상에 시연용 값을 넣는다. 원본 검증용 DB에서는 실행하지 않는다.
원료 사전이나 원문 변경 후 재분석이 필요하면 `ingredients`를 직접 실행한다.
[초기 상품과 원료 데이터 설명](../backend/app/products/data/missing-data.md)

## 개별 명령 찾아보기

아래 표는 해당 폴더에서 직접 실행할 때 사용한다. 통합 명령의 로컬 DB 검사는 적용되지 않는다.

| 폴더 | 명령 | 언제 |
| --- | --- | --- |
| 최상위 | `git status`, `git branch --show-current` | 변경 파일과 현재 브랜치 확인 |
| 최상위 | `git fetch origin`, `git diff --stat origin/dev...HEAD` | dev와 커밋된 변경 비교 |
| 최상위 | `gh pr list`, `gh pr checks` | GitHub CLI에서 열린 PR과 현재 PR의 CI 확인 |
| frontend | `npm ci`, `npm run dev` | 잠금 파일 기준 설치, 개발 서버 실행 |
| frontend | `npm run lint`, `npm test` | 코드 검사, 자동 테스트 |
| frontend | `npm run build`, `npm run start` | 배포용 빌드 후 실행 |
| backend | `uv sync --locked`, `uv run uvicorn app.main:app --reload` | 의존성 설치, API 실행 |
| backend | `docker compose ps`, `docker compose logs db` | DB 상태와 로그 확인 |
| backend | `docker compose up -d --wait db`, `docker compose stop db` | DB 시작과 중지 |
| backend | `uv run alembic current`, `uv run alembic heads` | 적용된 버전과 최신 버전 비교 |
| backend | `uv run alembic upgrade head`, `uv run alembic check` | 최신 구조 적용, 모델과 차이 검사 |
| backend | `uv run ruff check .`, `uv run pytest` | 코드 검사와 전체 테스트 |
| backend | `uv run pytest -k order -v`, `uv run pytest --lf` | 주문 관련 테스트, 직전 실패 재검사 |
| backend | `uv run python -m app.products.backfill_sizes` | 기존 의류 옵션에 누락된 실측 연결 |
| backend | `uv run python -m app.products.label_checks` | 원료를 저절로 읽지 못해 사람이 확인할 상품 보기 |
| tools/dog-model | `uv run --no-project python -m dog_look.server` | [별도 설치 후 강아지 사진 분석 서버 실행](../tools/dog-model/README.md) |

DB 초기화, Git 푸시, PR 생성은 통합 명령에 포함하지 않는다.
