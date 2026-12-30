#!/usr/bin/env bash
# GPU 서버에서 처음 한 번 실행한다. 이 뒤로는 켤 때마다 저절로 사이트와 같은 코드로 맞추고 켜진다.
# 사용법: sudo /opt/dog-gpu/repo/tools/dog-model/gpu/setup.sh <https://를 뺀 사이트 주소>
set -Eeuo pipefail
trap 'echo "여기서 멈췄습니다: $BASH_COMMAND"' ERR

[ "$(id -u)" = 0 ] || { echo "sudo로 실행하세요."; exit 1; }
site=${1:?사이트 주소를 적으세요}
site=${site#https://}
echo "SITE=${site%%/*}" >/opt/dog-gpu/config

echo "1/3 GPU와 도커 확인"
nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader
command -v docker >/dev/null || dnf install -y -q docker
command -v nvidia-ctk >/dev/null || { echo "nvidia-container-toolkit이 없습니다. NVIDIA 드라이버가 든 AMI로 만들었는지 보세요."; exit 1; }
nvidia-ctk runtime configure --runtime=docker >/dev/null 2>&1
systemctl enable -q docker
systemctl restart docker

echo "2/3 이미지 만들기 (처음에는 약 6GB를 받아 몇 분 걸립니다)"
here=$(cd "$(dirname "$0")" && pwd -P)
"$here/update.sh"

echo "3/3 켤 때마다 저절로 맞추게 하기"
cat >/etc/systemd/system/dog-gpu.service <<UNIT
[Unit]
Description=GPU 3D dog maker: follow the code of the site
After=docker.service network-online.target
Wants=network-online.target
[Service]
Type=oneshot
ExecStart=$here/update.sh
UNIT
cat >/etc/systemd/system/dog-gpu.timer <<UNIT
[Unit]
Description=GPU 3D dog maker: check every minute
[Timer]
OnBootSec=10s
OnUnitInactiveSec=60s
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable -q --now dog-gpu.timer
echo "끝났습니다. 켜졌는지 보기: curl -s localhost:8200/health  (isReady가 true면 준비된 것)"
