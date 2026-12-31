#!/usr/bin/env bash
# 사이트에 배포된 것과 같은 코드로 3D 강아지 서버를 켠다. setup.sh가 1분마다 부르게 해 둔다.
# 코드가 그대로고 GPU도 잡혀 있으면 아무것도 하지 않는다. 사이트에 물어볼 수 없으면 있던 것을 그대로 켠다.
set -Eeuo pipefail

# 켜져 있는 서버가 GPU를 쓰고 있는지. 끊긴 GPU는 컨테이너를 새로 만들어야 다시 잡힌다
is_fine() {
  [ "$(docker inspect -f '{{len .HostConfig.Devices}}' "$1")" != 0 ] || return 1 # 아래 --device 없이 켠 것
  docker exec "$1" sh -c 'nvidia-smi -L && : </dev/nvidia-uvm' >/dev/null 2>&1 || return 1
  case "$(curl -s --max-time 5 localhost:8200/health)" in *'"isBroken":true'*) return 1 ;; esac
}

# 함께 만들 강아지 수. 한 마리에 vCPU 2개, 메모리 4GB, GPU 메모리 3.3GB를 잡는다(g6.2xlarge에서 4마리에 14.1GB, 11.7GB를 썼다)
makers_for_this_server() {
  local cpu ram gpu
  cpu=$(($(nproc) / 2))
  ram=$(awk '/^MemTotal/ {print int($2 / 4000000)}' /proc/meminfo)
  gpu=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | awk 'NR == 1 {print int($1 / 3300)}')
  printf '%s\n' "$cpu" "$ram" "$gpu" | sort -n | head -1 | awk '{print ($1 < 1) ? 1 : $1}'
}

# 도중에 git이 이 파일을 새것으로 바꿔도 되게, 다 읽은 뒤에 시작한다
main() {
  local root=/opt/dog-gpu name=dog-gpu commit code device makers
  local -a devices=()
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

  # 켜는 중이라 드라이버가 아직이면 여기서 멈추고 1분 뒤에 다시 한다
  nvidia-smi -L >/dev/null || { echo "GPU가 아직 안 보임"; return 1; }
  if [ "$(docker inspect -f '{{.State.Running}} {{.Config.Image}}' "$name" 2>/dev/null)" = "true $name:$code" ]; then
    if is_fine "$name"; then return; fi
    echo "GPU를 못 쓰고 있어서 컨테이너를 새로 만듦"
  fi
  if ! docker image inspect "$name:$code" >/dev/null 2>&1; then
    echo "새 코드로 이미지를 만듦: $commit"
    git checkout -q --force --detach "$commit"
    docker build -q -f tools/dog-model/gpu/Dockerfile -t "$name:$code" tools/dog-model
  fi
  # --gpus만 주면 systemctl daemon-reload 때 GPU가 끊긴다. 장치를 하나씩 적어 두면 안 끊긴다
  # https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/troubleshooting.html
  nvidia-modprobe -u -c=0 || true # 켠 직후에는 nvidia-uvm이 아직 없을 수 있다
  for device in /dev/nvidia[0-9]* /dev/nvidiactl /dev/nvidia-uvm /dev/nvidia-uvm-tools; do
    if [ -e "$device" ]; then devices+=(--device "$device"); fi
  done
  docker rm -f "$name" >/dev/null 2>&1 || true
  makers=$(makers_for_this_server)
  docker run -d --name "$name" --restart unless-stopped --gpus all "${devices[@]}" -p 8200:8200 \
    --log-driver local -v dog-gpu-models:/models -v dog-gpu-dogs:/dogs \
    -e S3_BUCKET=purrfect-fit-images-2233 -e S3_REGION=ap-northeast-2 -e DOG_MAKERS="$makers" "$name:$code" >/dev/null
  docker image prune -af >/dev/null
  docker builder prune -f --filter until=168h >/dev/null 2>&1 || true
  echo "켬: $commit, 함께 만드는 수 $makers"
}

main "$@"
exit
