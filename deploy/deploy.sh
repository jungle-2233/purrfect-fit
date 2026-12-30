#!/usr/bin/env bash
# 서버에서 새 버전을 켠다. 실패하면 이전 버전으로 되돌린다. GitHub Actions가 부른다.
# 사용법: /opt/purrfect-fit/releases/<커밋>/deploy.sh <ECR 저장소 주소>
set -Eeuo pipefail
umask 077
export HOME=${HOME:-/root}
export AWS_DEFAULT_REGION=ap-northeast-2

release=$(cd "$(dirname "$0")" && pwd -P)
root=$(dirname "$(dirname "$release")")
repository=$1
tag=$(basename "$release")

# GitHub 로그는 누구나 볼 수 있다. 에러에 비밀 값이 섞일 수 있어 자세한 내용은 서버에만 남긴다
exec 3>&1 >"$root/deploy.log" 2>&1
say() { echo "$*" | tee /dev/fd/3; }
step="준비"
trap 'say "실패한 단계: $step. 자세한 내용은 서버의 $root/deploy.log에 있습니다."' ERR
# 실패한 버전의 비밀 값은 서버에 남기지 않는다. 지금 쓰는 버전의 값은 되돌릴 때 필요하다
trap '[ "$release" -ef "$root/current" ] || rm -f "$release/secrets.env" "$release/.env"' EXIT

# 인증서와 도메인까지 맞아야 열린다. 첫 인증서를 받을 시간을 준다
site_opens() {
  local domain
  domain=$(sed -n 's/^DOMAIN=//p' "$release/.env")
  curl -fsS -o /dev/null --max-time 10 --retry 24 --retry-delay 5 --retry-all-errors "https://$domain/api/products"
}
compose() { docker compose --project-directory "$1" -f "$1/compose.yaml" "${@:2}"; }

step="비밀 값 받기"
aws ssm get-parameters-by-path --path /purrfect-fit --with-decryption \
  --query 'Parameters[].[Name,Value]' --output text |
  while IFS=$'\t' read -r name value; do
    printf '%s=%s\n' "${name##*/}" "$value"
  done >"$release/secrets.env"
for name in DATABASE_URL JWT_SECRET_KEY DOMAIN; do
  step="Parameter Store의 /purrfect-fit/$name 확인"
  grep -q "^$name=." "$release/secrets.env"
done
{
  grep '^DOMAIN=' "$release/secrets.env"
  echo "REPOSITORY=$repository"
  echo "TAG=$tag"
  grep '^DOG_GPU_URL=' "$release/secrets.env" || true # 없어도 된다
} >"$release/.env"

step="이미지 받기"
aws ecr get-login-password | docker login --username AWS --password-stdin "${repository%%/*}"
compose "$release" pull

# 여기까지 실패하면 돌고 있는 이전 버전은 그대로다
step="DB 표와 공통코드 반영"
for command in "alembic upgrade head" "python -m app.codes.seed" "python -m app.products.aliases"; do
  # shellcheck disable=SC2086  # 띄어쓰기로 나눠야 한다
  compose "$release" run --rm --no-deps -T backend $command </dev/null
done

step="새 버전 켜기"
if ! { compose "$release" up -d --wait --wait-timeout 900 --remove-orphans && site_opens; }; then
  compose "$release" ps -a || true
  compose "$release" logs --tail 100 || true
  if [ -e "$root/current" ]; then
    step="이전 버전으로 되돌리기"
    previous=$(cd "$root/current" && pwd -P)
    compose "$previous" up -d --wait --wait-timeout 300 --remove-orphans
    say "새 버전이 켜지지 않아 이전 버전($(basename "$previous"))으로 되돌렸습니다. 자세한 내용은 서버의 $root/deploy.log에 있습니다."
  else
    say "첫 배포가 켜지지 않았거나 https 주소가 열리지 않습니다. 도메인의 A 레코드도 확인하세요. 자세한 내용은 서버의 $root/deploy.log에 있습니다."
  fi
  exit 1
fi

step="정리"
ln -sfn "$release" "$root/current"
find "$root/releases" -mindepth 1 -maxdepth 1 ! -name "$tag" -exec rm -rf {} +
docker image prune -af
say "배포 완료: $tag"
