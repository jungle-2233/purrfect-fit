# 이렇개 딱맞냥

AI 펫 쇼핑몰. 프론트엔드는 `frontend/`(Next.js), 백엔드는 `backend/`(FastAPI, 예정)에 둡니다.

## 프론트엔드 실행 방법

Node 버전은 저장소 최상위 `.nvmrc`를 따릅니다 (`nvm use`).

```bash
git clone https://github.com/jungle-2233/purrfect-fit.git
cd purrfect-fit/frontend
npm ci
cp .env.example .env.local
npm run dev
```

브라우저에서 http://localhost:3000 을 엽니다.

> `NEXT_PUBLIC_`로 시작하는 환경 변수는 브라우저에 그대로 공개됩니다. 비밀 키는 넣지 마세요.
