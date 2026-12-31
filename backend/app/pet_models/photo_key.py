"""사진 묶음을 알아보는 짧은 값. 화면의 photoKeyOf와 똑같이 계산한다.

화면 코드는 frontend/src/entities/pet/petModel.ts에 있다.
한쪽만 고치면 저장한 3D 대신 사진이 보인다.
두 쪽 테스트가 같은 예시(PHOTO_KEY_EXAMPLE)로 같은 값인지 확인한다.
"""

from collections.abc import Iterable
from urllib.parse import urlsplit

_MASK = 0xFFFFFFFF


def photo_key_of(images: Iterable[tuple[str, str]]) -> str:
    """images: (방향, 사진 주소). 주소 뒤쪽의 서명은 부를 때마다 바뀌어 파일 경로만 본다."""
    text = "\n".join(sorted(f"{angle}:{urlsplit(url).path}" for angle, url in images))
    a, b = 0xDEADBEEF, 0x41C6CE57
    for code in map(ord, text):
        a = (a ^ code) * 2654435761 & _MASK
        b = (b ^ code) * 1597334677 & _MASK
    a = (a ^ a >> 16) * 2246822507 & _MASK ^ (b ^ b >> 13) * 3266489909 & _MASK
    b = (b ^ b >> 16) * 2246822507 & _MASK ^ (a ^ a >> 13) * 3266489909 & _MASK
    return _base36((b & 0x1FFFFF) << 32 | a)


def _base36(number: int) -> str:
    digits = ""
    while number:
        number, rest = divmod(number, 36)
        digits = "0123456789abcdefghijklmnopqrstuvwxyz"[rest] + digits
    return digits or "0"
