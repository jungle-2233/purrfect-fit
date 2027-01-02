# 공통 규칙

프론트엔드 규칙은 `frontend/AGENTS.md`, 백엔드 규칙은 `backend/AGENTS.md`에 있다.

펫 에이전트 코드나 테스트를 바꿀 때는 변경할 내용에 해당하는 지침을 먼저 읽는다.

- [기능 연결·대화 실행·저장](backend/app/pet_agent/AGENTS.md)
- [반려견 변화 검증·프로필 반영](backend/app/pet_changes/AGENTS.md)
- [쇼핑·추천·상품 판정](backend/app/recommendations/AGENTS.md)

## 커밋

- 커밋 하나에 `frontend/`와 `backend/` 변경을 함께 넣지 않는다. 둘 다 고쳤으면 나눈다. (CI `commit-check`가 검사)
- 제목 형식: `<type>(fe|be): 내용`. 공통 문서·설정은 범위 없이 `<type>: 내용`.
  - 예: `feat(fe): 후기 목록 화면 추가`, `feat(be): 후기 목록 API 추가`, `chore: README 실행 방법 수정`
  - type: feat(기능), fix(버그), refactor(정리), docs(문서), chore(설정)
- 커밋 메시지와 PR 본문에 AI를 공동 작성자로 넣지 않는다 (`Co-authored-by: Claude`, `Co-authored-by: Copilot` 등, "Generated with ..." 문구 포함).

## PR

- 기능 하나에 브랜치 하나, PR 하나. 프론트와 백을 함께 고쳐도 PR은 하나로 올리고 커밋만 나눈다.
- PR 본문은 `.github/pull_request_template.md` 형식을 따른다.
- PR을 올릴 때 담당자(assignee)에 본인을 넣는다 (`gh pr create --assignee @me`).
- PR을 올릴 때 리뷰어 2명을 넣는다 (`gh pr create --reviewer <아이디>`). dev는 승인 2명이 필요하다. PR 작성자는 빼고 아래 순서로 2명을 채운다.
  1. 팀장 `yeooonee`
  2. 바꾼 파일을 최근에 많이 고친 사람 (머지 커밋만 남긴 사람은 뺀다): `gh api "repos/jungle-2233/purrfect-fit/commits?path=<파일>&sha=dev&per_page=5" --jq '.[].author.login'`
  3. 관련 이슈의 담당자
  4. 같은 폴더(기능)를 최근에 고친 사람
  5. 팀원(`chan95821`, `silverzzo`, `hoon2005`, `ljw0320`) 중 열린 PR의 리뷰 요청이 가장 적은 사람: `gh pr list --state open --json reviewRequests --jq '[.[].reviewRequests[].login] | group_by(.) | map("\(.[0]) \(length)") | .[]'` (목록에 없는 사람은 0건)

## 프로젝트

- AI 펫 쇼핑몰 "이렇개 딱맞냥". `frontend/`는 Next.js, `backend/`는 FastAPI.

## 브랜치

- 최신 dev에서 새 브랜치를 만들고 PR도 dev로 올린다. main과 dev에 직접 push하지 않는다.
- 이름: `<type>/<기능>` (영어 소문자와 `-`만, fe/be 구분 없음). 예: `feat/review-list`, `fix/login-error`, `docs/readme-setup`

## 공통 DB

공통 DB의 기준은 `backend/app/*/models.py`다. 프론트와 백엔드 코드를 모두 여기에 맞춘다.

- 데이터를 다루는 코드를 쓰기 전에 관련 `models.py`를 먼저 읽는다. 표, 칸, 정해진 값(`male`, `unknown` 등)을 추측하거나 새로 만들지 않는다.
- 프론트 타입과 API 필드는 DB 칸 이름을 camelCase로 바꿔 쓴다. 예: `chest_cm` → `chestCm`. 단, `id`는 `petId`, `productId`처럼 쓰고, `s3_key`는 백엔드가 `imageUrl`로 바꿔 보낸다.
- 코드가 DB와 맞지 않으면 코드를 DB에 맞춘다.
- 코드보다 표를 고치는 편이 훨씬 낫고 영향도 적으면, 고치지 말고 멈춘 뒤 아래 내용으로 제안한다.
  - 바꿀 표와 칸, 이유
  - 코드로 해결할 때와 표를 고칠 때의 비교
  - 영향받는 코드, 담당자, 이미 저장된 데이터
- **사용자가 그 변경을 승인하기 전에는 `models.py`와 `migrations/`를 절대 고치지 않는다.** 표와 칸의 추가, 삭제, 이름, 타입, 제약 조건, 정해진 값이 모두 해당한다. "기능을 만들어 줘" 같은 요청은 승인이 아니다.
- 승인받아도 승인받은 부분만 고치고, 다른 팀원에게 알려야 한다고 사용자에게 말한다.

## 데이터 형식 문서

- 데이터를 다루는 기능을 만들기 전에 `docs/data-format/README.md`를 읽고, 거기 적힌 기능별 문서를 읽는다.
- DB 코드(`models.py`, `seed.py`)에 있거나 `decisions.md`의 결정 칸에 정해진 내용은 ✅ 표시가 없어도 확정이다. 다시 묻지 않고 따른다.
- **그 밖에 ✅ 표시가 없는 내용은 아직 정하지 않은 제안이다.** `decisions.md`의 결정 칸이 비어 있거나 "확인 필요", "추가고민"이라고 적힌 부분도 아직 정하지 않은 것이다. 이번 작업에 쓰이면 코드를 쓰기 전에 어떤 제안인지, 다른 방법은 무엇인지, 누구에게 확인할지 사용자에게 알리고 답을 기다린다. "기능을 만들어 줘" 같은 요청은 승인이 아니다.
- 제안이 정해지면 같은 PR에서 문서를 고치고 ✅로 표시한다.

## 작업 범위

- 요청받은 기능과 폴더만 고친다. 다른 곳도 고쳐야 하면 먼저 물어본다.
- 새 패키지는 이유를 설명하고 승인받은 뒤 설치한다.
- 비밀 키와 `.env.local`은 커밋하지 않는다.

## Git·npm 안전 규칙 (README "처음 시작하는 팀원이 자주 하는 실수"와 같은 내용)

- 작업 전 `git branch`로 현재 브랜치를 확인한다. dev·main이면 새 브랜치부터 만든다.
- `git add .`/`-A` 대신 `git status`로 확인하고 고친 파일만 add한다.
- npm 명령은 `frontend/`에서만 실행한다. 최상위에 생긴 `package-lock.json`은 커밋하지 않는다.
- 의존성은 `npm ci`로 설치한다. `npm install`은 패키지를 추가할 때만 쓰고, `package-lock.json` 변경을 알린다.
- dev를 받은 뒤 `package-lock.json`이 바뀌었으면 `npm ci`를 다시 실행한다.
- `.env.example`에 변수가 추가되면 사용자에게 `.env.local`에도 넣으라고 알린다.
- `git push --force`, `git reset --hard`, 브랜치 삭제는 사용자 승인 없이 하지 않는다.
- 충돌(conflict)은 임의로 해결하지 말고 내용을 보여준 뒤 확인받는다.
- 에러는 요약하지 말고 메시지 원문을 함께 보고한다.
