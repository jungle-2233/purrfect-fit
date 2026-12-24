# 공통 규칙

프론트엔드 규칙은 `frontend/CLAUDE.md`(→ `frontend/AGENTS.md`)에 있다.

## 커밋

- 커밋 하나에 `frontend/`와 `backend/` 변경을 함께 넣지 않는다. 둘 다 고쳤으면 나눈다. (CI `commit-check`가 검사)
- 제목 형식: `<type>(fe|be): 내용`. 공통 문서·설정은 범위 없이 `<type>: 내용`.
  - 예: `feat(fe): 후기 목록 화면 추가`, `feat(be): 후기 목록 API 추가`, `chore: README 실행 방법 수정`
  - type: feat(기능), fix(버그), refactor(정리), docs(문서), chore(설정)

## PR

- 프론트와 백은 PR을 나누는 것이 기본이다.
- 이미 쓰는 API의 형식을 바꿀 때만 한 PR에 올리고, 그때도 커밋은 나눈다.
