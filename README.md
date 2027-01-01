# 이렇개 딱맞냥

AI 펫 쇼핑몰. 프론트엔드는 `frontend/`(Next.js), 백엔드는 `backend/`(FastAPI)에 둡니다.

## 로컬 개발 빠른 시작

Node.js 26, uv, Docker를 준비하고 저장소 최상위에서 실행합니다.

| 처음 설치 | 매일 실행 | dev 반영 후 | PR 전 검사 |
| --- | --- | --- | --- |
| `node dev.mjs setup` | `node dev.mjs dev` | `node dev.mjs sync` | `node dev.mjs check` |

Ctrl+C로 서버를 종료하고 `node dev.mjs stop`으로 DB를 중지합니다.
[전체 명령어 가이드](docs/commands.md)에서 시연 데이터, 원료 분석, 개별 검사와 실행 순서 미리보기를 확인하세요.

## 프론트엔드 실행 방법

Node 버전은 저장소 최상위 `.nvmrc`를 따릅니다 (`nvm use`).

```bash
git clone https://github.com/jungle-2233/purrfect-fit.git
cd purrfect-fit
git switch dev
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

브라우저에서 http://localhost:3000 을 엽니다.

> `NEXT_PUBLIC_`로 시작하는 환경 변수는 브라우저에 그대로 공개됩니다. 비밀 키는 넣지 마세요.

## 백엔드 실행 방법

[uv](https://docs.astral.sh/uv/)와 Docker Desktop이 필요합니다 (Mac은 `brew install uv`). Python 3.14는 uv가 알아서 받습니다.

```bash
cd backend
uv sync
cp .env.example .env
docker compose up -d --wait db
uv run alembic upgrade head
uv run python -m app.codes.seed
uv run python -m app.auth.seed
uv run uvicorn app.main:app --reload
```

http://localhost:8000/ready 에 `{"status":"ok"}`가 나오면 성공입니다. API 목록은 http://localhost:8000/docs 에서 봅니다.

- dev를 받은 뒤에는 `uv sync`, `uv run alembic upgrade head`, `uv run python -m app.codes.seed`, `uv run python -m app.products.aliases`(원료 사전)를 다시 실행합니다.
- 상품을 넣은 뒤에는 `uv run python -m app.products.read_ingredients`로 원료를 읽습니다.
- 새 옷 상품의 3D 옷을 저절로 만들려면 `tools/dog-clothes/README.md`대로 서버를 하나 더 켜고 `.env`의 `DOG_CLOTHES_URL`을 채웁니다. 비워 두면 만들지 않습니다.
- `uv run python -m app.auth.seed`는 로그인 화면의 "테스트 계정 정보 자동 입력"에 쓰는 테스트 계정(`demo@purrfect.test`)을 로컬 DB에 넣습니다. `COOKIE_SECURE=false`일 때만 실행됩니다.
- `uv run python -m app.places.seed`는 예약과 견적을 써 볼 가상 미용실·호텔을 넣습니다. 다시 실행하면 처음 값으로 되돌립니다.
- `uv run python -m app.consults.seed`는 AI 건강 상담에 답할 가상 병원 2곳과 수의사 계정(`vet-a@purrfect.test`, `vet-b@purrfect.test`)을 넣습니다. `app.seller.seed`를 먼저 실행하고, 처음에는 환경변수 `DEMO_VET_PASSWORD`에 두 계정의 비밀번호(8자 이상)를 적습니다. 비밀번호는 커밋하지 않습니다.
- `uv run python -m app.consults.sources load`는 AI 건강 상담의 근거 자료를 넣습니다. 담당자가 원문과 비교한 자료만 `uv run python -m app.consults.sources review <이메일> 1 2 5`처럼 번호로 검토 표시를 하고, 표시한 자료만 화면에 나옵니다. AI는 적은 말이 위험한지와 주제만 고르고, `PHOTO_LLM_*`(비어 있으면 `LLM_*`) 모델을 씁니다. 키가 없으면 낱말 규칙만 씁니다.
- 카테고리, 원료 같은 공통코드는 `backend/app/codes/seed.py`의 목록에 한 줄을 더해 추가합니다.
- DB는 `docker compose stop`으로 끕니다. `docker compose down -v`는 DB 데이터를 모두 지웁니다.
- 폴더 역할과 코드 규칙은 `backend/AGENTS.md`에 있습니다.

## 처음 시작하는 팀원이 자주 하는 실수

1. **Node 버전 확인**: `node -v`가 v26인지 먼저 확인합니다. 버전이 다르면 `npm ci`나 build가 이상하게 실패할 수 있습니다.
2. **dev를 pull한 뒤 `npm ci` 다시 실행**: pull로 `package-lock.json`이 바뀌었으면 꼭 다시 실행합니다. 다른 사람이 추가한 패키지가 없으면 실행이 깨집니다.
3. **`npm install`을 함부로 쓰지 않기**: `package-lock.json`이 바뀌어 의도치 않은 변경이 커밋에 섞입니다. 평소에는 `npm ci`만 씁니다.
4. **dev에서 바로 작업하지 않기**: 커밋 전에 `git branch`로 현재 브랜치를 확인합니다. 실수로 dev에 커밋했다면 push하지 말고 팀에 물어봅니다.
5. **`git add .` 대신 확인 후 추가**: `git status`로 바뀐 파일을 보고, 내가 고친 파일만 add합니다.
6. **PR에 충돌(conflict)이 뜨면**: 그 PR의 작성자가 최신 dev를 합쳐 직접 풉니다. 상대 코드를 왜 그렇게 고쳤는지 모를 때만 그 코드를 쓴 사람에게 물어봅니다.
7. **상의 없이 쓰지 않을 명령**: `git push --force`, `git reset --hard`
8. **`.env.example`이 바뀌었을 때**: 새로 생긴 환경 변수를 내 `.env.local`에도 직접 추가합니다.
9. **PR 머지 후**: 작업 브랜치는 지우고, 다음 작업은 최신 dev에서 새 브랜치로 시작합니다.
10. **에러가 나면**: "안 돼요" 대신 터미널에 나온 에러 메시지 전문을 복사해서 질문합니다.

## 커밋·PR 규칙

- 커밋 하나에 `frontend/`와 `backend/` 변경을 함께 넣지 않습니다. 둘 다 고쳤으면 커밋을 나눕니다. PR마다 `commit-check`가 검사합니다.
- 커밋 제목 형식
  - 프론트: `feat(fe): 후기 목록 화면 추가`
  - 백엔드: `feat(be): 후기 목록 API 추가`
  - 공통 문서·설정: `chore: README 실행 방법 수정`
  - 앞 단어: feat(기능), fix(버그), refactor(정리), docs(문서), chore(설정)
- 브랜치 이름은 기능 단위로 `<type>/<기능>` 형식입니다 (영어 소문자와 `-`만). 예: `feat/review-list`, `fix/login-error`
- 기능 하나에 브랜치 하나, PR 하나입니다. 프론트와 백을 함께 고쳐도 PR은 하나로 올리고, 커밋 제목만 `feat(fe)`, `feat(be)`로 나눕니다.

## 파일을 나누는 이유

같은 파일을 여럿이 고치면 충돌이 잦고, 오류 위치를 찾기 어렵고, 다시 쓰기 어렵습니다. 그래서 `src/` 파일은 300줄을 넘으면 lint가 실패합니다. 폴더 역할은 `frontend/AGENTS.md`에 있습니다.

```text
# 몰아넣은 예                # 나눈 예
app/reviews/page.tsx          app/reviews/page.tsx               배치만
  (화면+상태+API+타입)        features/reviews/components/ReviewList.tsx
                              features/reviews/hooks/useReviews.ts
                              features/reviews/api.ts, types.ts
```
