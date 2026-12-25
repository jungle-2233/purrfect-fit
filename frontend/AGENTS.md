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
- `entities/<데이터>/`: 여러 기능이 함께 쓰는 데이터의 타입·API·저장소. 화면 요소는 두지 않는다.
  - `pet/`: 강아지 프로필, `product/`: 상품, `session/`: 로그인 상태
  - 타입을 바꾸면 쓰는 기능이 모두 영향을 받으므로 PR에 적고 팀에 알린다.
- `lib/`: 공통 함수와 API 기본 설정.
- `public/<용도>/`: 이미지. 폴더 이름은 날짜나 시안 번호가 아니라 용도로 짓는다. 쓰지 않는 이미지는 커밋하지 않는다.
- 빈 폴더는 미리 만들지 않는다.

## import 방향

- `app` → `features` → `components` → `entities` → `lib` 순서로만 가져다 쓴다. 거꾸로는 안 된다.
- 다른 폴더의 코드는 `@/`로 가져온다. `../`는 같은 기능 안에서만 쓴다.
- 이 규칙들은 ESLint `local/import-boundaries`가 막는다 (`eslint-rules/`). 테스트 파일(`.test.mjs`)은 `@/`를 쓸 수 없어 검사하지 않는다.
- 기능끼리는 서로 가져다 쓰지 않는다. 두 기능이 같은 데이터를 쓰면 `entities/`로 옮기고, 두 기능 화면을 함께 보여 줘야 하면 `app/`의 페이지에서 조합한다.
- 처음엔 기능 안에 두고, 두 번째 기능이 쓰게 될 때 `entities/`나 `components/`로 옮긴다. 모양만 비슷하고 따로 바뀔 코드는 합치지 않는다.

## 공통 데이터

- 강아지 정보는 `entities/pet`의 `DogProfile`과 `useDogProfile`을 쓴다. `MockPetProfile`은 없앨 데모용이므로 새 코드에서 쓰지 않는다. 섞어 쓰면 등록한 알레르기가 추천에 반영되지 않는다.
- 상품 이름·가격·이미지는 예시라도 `entities/product`에만 적는다. 기능에만 필요한 값(원료, 치수표)은 기능 안에 두고 `productId`로 연결한다.

## 코드 작성 규칙

- 새 화면이나 요소를 만들기 전에 `src/components/`·`src/entities/`·`src/lib/`에 이미 있는 공통 컴포넌트·데이터·함수를 먼저 확인해 재사용한다.
- 공통 컴포넌트·공통 데이터를 수정할 때는 모든 사용처를 먼저 확인하고, 다른 화면의 레이아웃·색상·동작이 의도치 않게 바뀌지 않게 한다. 영향이 있으면 먼저 알린다.
- 파일 하나는 한 가지 역할만 맡는다.
- 코드를 추가하기 전에 어느 파일에 둘지 먼저 정한다. 300줄을 넘길 것 같으면 먼저 나눈다 (ESLint `max-lines`가 막는다. `.js`는 검사하지 않으므로 직접 지킨다).
- `entities/`나 `components/`에 있는 이름을 기능 안에서 다시 쓰지 않는다. 예: 입력 폼용 훅은 `useDogProfile`이 아니라 `useDogProfileForm`.
- 헤더를 새로 만들지 않는다. `ShopHeader`를 쓰고, 필요한 차이는 props로 받는다.
- 서버 호출과 계산 코드를 화면 컴포넌트 안에 쓰지 않는다.
- `"use client"`는 필요한 작은 컴포넌트에만 붙인다.
- 규칙을 피하려고 `eslint-disable`을 쓰지 않는다.

## 서버 호출

- 서버 주소는 `NEXT_PUBLIC_API_URL`만 쓰고 코드에 직접 적지 않는다. `NEXT_PUBLIC_` 값은 브라우저에 공개되므로 비밀 키를 넣지 않는다.

## 끝내기 전 확인

- `frontend/`에서 `npm run lint`, `npm run build`, `npm test`를 통과시키고 결과를 알린다. CI도 같은 검사를 한다.
