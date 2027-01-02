"""공공데이터 반영 스크립트와 조회가 공유하는 업체 설명 구역."""

import re
from dataclasses import dataclass

START = "[공공데이터 이용 정보]"
END = "[공공데이터 이용 정보 끝]"
BLOCK = re.compile(
    r"(?:\A|\n\n)" + re.escape(START) + r"\n(?P<body>.*?)\n" + re.escape(END) + r"\Z",
    re.S,
)
PRICE_PREFIX = "요금 참고 · "


@dataclass(frozen=True)
class PublicReference:
    source_note: str
    price_text: str | None


def read_public_reference(description: str | None) -> PublicReference | None:
    block = BLOCK.search(description or "")
    if block is None:
        return None
    note, *lines = block["body"].splitlines()
    price = next(
        (line.removeprefix(PRICE_PREFIX) for line in lines if line.startswith(PRICE_PREFIX)),
        None,
    )
    return PublicReference(source_note=note, price_text=price)
