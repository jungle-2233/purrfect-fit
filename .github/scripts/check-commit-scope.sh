#!/usr/bin/env bash
# frontend/와 backend/를 함께 바꾼 커밋(병합 커밋 제외)이 있으면 실패한다.
# 사용법: check-commit-scope.sh <base> [head]
set -euo pipefail
base=$1
head=${2:-HEAD}
bad=0
for c in $(git rev-list --no-merges "$base..$head"); do
  files=$(git diff-tree --root --no-commit-id --name-only -r "$c")
  if grep -q '^frontend/' <<<"$files" && grep -q '^backend/' <<<"$files"; then
    echo "::error::$(git log -1 --format='%h %s' "$c") — frontend/와 backend/를 함께 변경했습니다. 커밋을 나눠 주세요."
    bad=1
  fi
done
[ "$bad" -eq 0 ] && echo "OK: 모든 커밋이 frontend/와 backend/를 나눠 변경했습니다."
exit "$bad"
