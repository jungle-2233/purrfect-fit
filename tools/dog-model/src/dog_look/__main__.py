"""명령어로 쓰기: python -m dog_look --front 정면.jpg --right 오른쪽.jpg -o look.json"""

import argparse
import json
import sys
from pathlib import Path

from .reader import VIEWS, read_look

NAMES = {"front": "정면", "right": "오른쪽", "left": "왼쪽", "back": "뒤", "belly": "배"}
FAILURES = {
    "bad_photo": "사진 파일을 열 수 없음",
    "no_dog": "강아지를 찾지 못함",
    "belly_only": "배 사진 말고 다른 방향 사진이 필요함",
}


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="dog_look", description="강아지 사진에서 3D 강아지의 특징 값(DogLook JSON)을 읽는다"
    )
    for view in VIEWS:
        parser.add_argument(f"--{view}", type=Path, metavar="사진", help=f"{NAMES[view]} 사진")
    parser.add_argument("-o", "--out", type=Path, required=True, help="결과를 저장할 JSON 파일")
    args = parser.parse_args()

    paths = {view: path for view in VIEWS if (path := getattr(args, view))}
    if not paths:
        parser.error("사진을 한 장 이상 넣어 주세요")
    for path in paths.values():
        if not path.is_file():
            parser.error(f"사진이 없습니다: {path}")
        if args.out.resolve() == path.resolve():
            parser.error("결과 파일이 사진을 덮어쓰게 됩니다")

    result = read_look({view: path.read_bytes() for view, path in paths.items()})
    if result["failure"]:
        sys.exit(f"읽지 못했습니다: {FAILURES[result['failure']]}")
    args.out.write_text(
        json.dumps(result["look"], ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    similar = " (비슷한 모습)" if result["isSimilar"] else ""
    print(f"저장: {args.out} / 3D 묶음 {result['kind']}{similar}, 털 길이 {result['coat']}")
    for view, why in result["unused"].items():
        print(f"쓰지 못한 사진 - {NAMES[view]}: {why}", file=sys.stderr)
    for item, why in result["missing"].items():
        print(f"못 읽음 - {item}: {why}", file=sys.stderr)


if __name__ == "__main__":
    main()
