# 이렇개 딱맞냥

AI 펫 쇼핑몰. 프론트엔드는 `frontend/`(Next.js), 백엔드는 `backend/`(FastAPI, 예정)에 둡니다.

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

## 커밋·PR 규칙

- 커밋 하나에 `frontend/`와 `backend/` 변경을 함께 넣지 않습니다. 둘 다 고쳤으면 커밋을 나눕니다. PR마다 `commit-check`가 검사합니다.
- 커밋 제목 형식
  - 프론트: `feat(fe): 후기 목록 화면 추가`
  - 백엔드: `feat(be): 후기 목록 API 추가`
  - 공통 문서·설정: `chore: README 실행 방법 수정`
  - 앞 단어: feat(기능), fix(버그), refactor(정리), docs(문서), chore(설정)
- PR도 프론트와 백으로 나누는 것이 기본입니다. 이미 쓰는 API의 형식을 바꿀 때만 한 PR에 올리고, 그때도 커밋은 나눕니다.

## 파일을 나누는 이유

같은 파일을 여럿이 고치면 충돌이 잦고, 오류 위치를 찾기 어렵고, 다시 쓰기 어렵습니다. 그래서 `src/` 파일은 300줄을 넘으면 lint가 실패합니다. 폴더 역할은 `frontend/AGENTS.md`에 있습니다.

```text
# 몰아넣은 예                # 나눈 예
app/reviews/page.tsx          app/reviews/page.tsx               배치만
  (화면+상태+API+타입)        features/reviews/components/ReviewList.tsx
                              features/reviews/hooks/useReviews.ts
                              features/reviews/api.ts, types.ts
```
