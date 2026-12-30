#!/usr/bin/env bash
# 사이트에 배포된 것과 같은 코드로 3D 강아지 서버를 켠다. setup.sh가 1분마다 부르게 해 둔다.
# 코드가 그대로면 아무것도 하지 않는다. 사이트에 물어볼 수 없으면 있던 것을 그대로 켠다.
set -Eeuo pipefail

# 도중에 git이 이 파일을 새것으로 바꿔도 되게, 다 읽은 뒤에 시작한다
main() {
  local root=/opt/dog-gpu name=dog-gpu commit code
  # shellcheck disable=SC1091
  . "$root/config"
  cd "$root/repo"

  commit=$(curl -fsS --max-time 10 "https://$SITE/api/dog-maker/health" | sed -n 's/.*"commit":"\([0-9a-f]\{40\}\)".*/\1/p') || true
  if [ -n "$commit" ]; then
    git cat-file -e "$commit^{commit}" 2>/dev/null || git fetch -q --depth 1 origin "$commit"
  else
    commit=$(git rev-parse HEAD) # 사이트가 꺼졌거나, 이 기능이 배포되기 전이다
  fi
  code=$(git rev-parse "$commit:tools/dog-model")

  if [ "$(docker inspect -f '{{.State.Running}} {{.Config.Image}}' "$name" 2>/dev/null)" = "true $name:$code" ]; then
    return
  fi
  if ! docker image inspect "$name:$code" >/dev/null 2>&1; then
    echo "새 코드로 이미지를 만듦: $commit"
    git checkout -q --force --detach "$commit"
    docker build -q -f tools/dog-model/gpu/Dockerfile -t "$name:$code" tools/dog-model
  fi
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker run -d --name "$name" --restart unless-stopped --gpus all -p 8200:8200 \
    --log-driver local -v dog-gpu-models:/models -v dog-gpu-dogs:/dogs \
    -e S3_BUCKET=purrfect-fit-images-2233 -e S3_REGION=ap-northeast-2 "$name:$code" >/dev/null
  docker image prune -af >/dev/null
  docker builder prune -f --filter until=168h >/dev/null 2>&1 || true
  echo "켬: $commit"
}

main "$@"
exit
