<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## 폴더 역할 (src/ 기준)

- `app/`: 주소별 `page.tsx`, `layout.tsx`. `page.tsx`는 컴포넌트를 불러와 배치만 한다.
- `features/<기능>/`: 기능별 코드. `components/`(화면), `hooks/`(상태·동작), `api.ts`(서버 호출), `types.ts`(타입)로 나눈다.
- `components/`: 두 기능 이상에서 쓰는 공통 화면 요소.
- `lib/`: 공통 함수와 API 기본 설정.
- 빈 폴더는 미리 만들지 않는다.

## 코드 작성 규칙

- 파일 하나는 한 가지 역할만 맡는다.
- 코드를 추가하기 전에 어느 파일에 둘지 먼저 정한다. 300줄을 넘길 것 같으면 먼저 나눈다 (ESLint `max-lines`가 막는다).
- 서버 호출과 계산 코드를 화면 컴포넌트 안에 쓰지 않는다.
- `"use client"`는 필요한 작은 컴포넌트에만 붙인다.
- 규칙을 피하려고 `eslint-disable`을 쓰지 않는다.

## 서버 호출

- 서버 주소는 `NEXT_PUBLIC_API_URL`만 쓰고 코드에 직접 적지 않는다. `NEXT_PUBLIC_` 값은 브라우저에 공개되므로 비밀 키를 넣지 않는다.

## 끝내기 전 확인

- `frontend/`에서 `npm run lint`와 `npm run build`를 통과시키고 결과를 알린다.
