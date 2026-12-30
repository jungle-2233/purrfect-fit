#!/usr/bin/env bash
# GPU 서버에서 시간, 모습, 메모리를 재고 결과를 S3에 올린다. 사이트와 이미 만든 강아지는 건드리지 않는다.
# 사진은 S3의 dogs/test/photos.zip에 먼저 올려 둔다 (강아지마다 폴더 하나, 그 안에 front.jpg 등).
# 사용법: sudo /opt/dog-gpu/repo/tools/dog-model/gpu/test.sh
set -Eeuo pipefail
trap 'echo "여기서 멈췄습니다: $BASH_COMMAND"' ERR

place=s3://purrfect-fit-images-2233/dogs/test
export AWS_DEFAULT_REGION=ap-northeast-2
here=$(cd "$(dirname "$0")" && pwd -P)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT # 사진을 서버에 남기지 않는다
image=$(docker inspect -f '{{.Config.Image}}' dog-gpu)

aws s3 cp --only-show-errors "$place/photos.zip" "$work/photos.zip"
chmod 777 "$work"
docker run --rm --gpus all -v dog-gpu-models:/models -v "$work:/test" -v "$here:/gpu:ro" \
  -e S3_BUCKET= -e HF_HUB_OFFLINE=1 "$image" python /gpu/measure.py /test/photos.zip /test/result
aws s3 cp --only-show-errors "$work/result.zip" "$place/result.zip"
echo "결과: S3의 dogs/test/result.zip"
