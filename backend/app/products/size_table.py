"""AI가 옮겨 적은 사이즈표를 숫자로 바꾸고, 저장해도 되는지 확인한다. AI와 DB는 모른다.

사이즈 추천에 그대로 쓰이는 값이다. 조금이라도 이상하면 고쳐 쓰지 않고 SizeTableError를 낸다.
"""

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

type Part = Literal["neck", "chest", "back"]
type MeasureType = Literal["garment"]

PARTS: tuple[Part, ...] = ("neck", "chest", "back")
# 강아지 옷에 있을 수 있는 치수(cm). 벗어나면 가게의 오타이거나 다른 칸을 읽은 것이다
POSSIBLE = {"neck": (10, 100), "chest": (15, 150), "back": (8, 120)}
# 모아 둔 사이즈표 199개에서 가슴둘레는 등길이의 0.98배부터였다. 더 작으면 칸이 바뀐 것이다
LEAST_CHEST = 0.9
_LETTERS = {"SMALL": "S", "MEDIUM": "M", "LARGE": "L", "스몰": "S", "미디움": "M", "라지": "L"}
_SIZE = re.compile(r"(?:\d{0,2}X{1,5}[SL]|[SML]|SM|ML|G[ML]|FREE|프리|\d+호)")
# 옷을 쟀다고 말하는 글. 띄어쓰기를 뺀 글자와 견준다
_MEASURED_CLOTHES = re.compile(
    r"(?:제품|상품|의류|옷)의?실측(?:사이즈|치수|표|값)"
    r"|실측(?:사이즈|치수)(?:로재|입니다|이며|를기준)"
    r"|단면(?:기준|을측정|으로측정|길이)"
)
# 이런 말이 함께 있으면 강아지나 집에 있는 옷을 재라는 안내일 수 있다
_ABOUT_DOG = re.compile(r"아이|강아지|반려|애견|애완|체형|견주|모델|평소|착용")
# 옷을 쟀다는 말 뒤에 이런 말이 오면 그 말이 아니라는 뜻일 수 있다. 예: "제품 실측 사이즈가 아닌"
_DENIED = re.compile(r"아니|아닌|아닙|아님|않|다르|다른|다를|다릅|무관")
_CLOTHES_LINE = re.compile(r"의류|옷|제품|상품|실측")
_DOG_LINE = re.compile(r"추천|권장|강아지|반려|아이|몸")
_CELL = re.compile(r"(\d+(?:\.\d+)?)(?:[~-](\d+(?:\.\d+)?))?(?:CM)?")


class SizeTableError(ValueError):
    """이 표는 저장하면 안 된다. 글은 확인할 목록에 그대로 남는다."""


@dataclass(frozen=True)
class SizeRow:
    """사이즈 하나. 치수는 (작은 값, 큰 값)이고, 숫자가 하나면 작은 값이 None이다."""

    label: str
    neck: tuple[float | None, float | None]
    chest: tuple[float | None, float | None]
    back: tuple[float | None, float | None]


@dataclass(frozen=True)
class SizeTable:
    rows: tuple[SizeRow, ...]
    measure_type: MeasureType | None  # 옷을 쟀다는 글이 사진에 없으면 None


def size_name(text: str) -> str:
    """같은 사이즈를 같은 글자로 바꾼다. 예: xxl, 2XL(블랙) → 2XL"""
    name = re.sub(r"\([^)]*\)|\s", "", unicodedata.normalize("NFKC", text)).upper()
    name = _LETTERS.get(name, name)
    if many := re.fullmatch(r"(X{2,5})([SL])", name):
        name = f"{len(many[1])}X{many[2]}"
    return "XL" if name == "1XL" else name


def says_garment(notes: Sequence[str]) -> bool:
    """표 둘레의 글에 옷을 쟀다는 말이 있는지. 그림을 보고 정한 AI의 답은 자주 틀려서 안 쓴다."""
    sentences = [part for note in notes for part in re.split(r"[\n.※]", note)]
    lines = [text for sentence in sentences if (text := re.sub(r"\s", "", sentence))]
    for number, line in enumerate(lines):
        following = "".join(lines[number + 1 : number + 2])  # 부정문의 줄이 바뀌었을 수 있다
        if _ABOUT_DOG.search(line) or re.match("아니|아닌|아닙|아님", following):
            continue
        if any(not _DENIED.search(line, m.end()) for m in _MEASURED_CLOTHES.finditer(line)):
            return True
    return False


def pick_lines(rows: Sequence[tuple[str | None, SizeRow]]) -> tuple[list[SizeRow], bool]:
    """(줄의 이름, 치수)들에서 쓸 줄과, 두 줄 가운데 옷 치수인 줄을 고른 것인지.

    한 사이즈에 "의류"와 "추천"이 두 줄로 있으면 옷 치수인 줄만 쓴다. 어느 줄인지 모르면 에러다.
    """
    labels = [row.label for _, row in rows]
    if len(set(labels)) == len(labels):
        return [row for _, row in rows], False
    clothes = [row for line, row in rows if _is_clothes_line(line)]
    if [row.label for row in clothes] != list(dict.fromkeys(labels)):
        raise SizeTableError("같은 사이즈가 두 번 나와요. 어느 줄이 옷 치수인지 알 수 없어요.")
    return clothes, True


def size_in_option(name: str) -> str | None:
    """옵션 이름에 든 사이즈. 예: "[품절] 핑크 2XL" → 2XL. 없거나 두 개 이상이면 None"""
    text = re.sub(r"\[[^\]]*\]|\([^)]*\)", " ", unicodedata.normalize("NFKC", name)).upper()
    words = [_LETTERS.get(word, word) for word in re.split(r"[\s/,_:|-]+", text)]
    found = {size_name(word) for word in words if _SIZE.fullmatch(word)}
    return found.pop() if len(found) == 1 else None


def read_cell(text: str | None) -> tuple[float | None, float | None]:
    """표의 한 칸. "28~32" → (28, 32), "30cm" → (None, 30), 빈칸 → (None, None)"""
    cell = re.sub(r"\s", "", unicodedata.normalize("NFKC", text or "")).upper()
    cell = cell.replace("CM~", "~").replace("CM-", "-").translate(str.maketrans("〜∼–—−", "~~---"))
    cell = re.sub(r"\([^)\d]*\)", "", cell)  # "34cm (카라 제외)"
    cell = re.sub(r"\(?±\d+(?:\.\d+)?\)?", "", cell)  # "28 (±2)"의 오차는 치수가 아니다
    if cell in ("", "-", "~"):
        return None, None
    match = _CELL.fullmatch(cell)
    if match is None:
        raise SizeTableError(f"숫자가 아닌 칸이 있어요: {text}")
    low, high = float(match[1]), match[2] and float(match[2])
    if not high:
        return None, low
    if low > high:
        raise SizeTableError(f"범위의 앞뒤가 바뀌었어요: {text}")
    return (None, low) if low == high else (low, high)


def check_table(
    rows: Sequence[SizeRow],
    measure_type: MeasureType | None,
    sold: set[str],
) -> tuple[SizeTable, list[str]]:
    """저장할 표와, 빼놓은 사이즈를 알리는 글. sold = 옵션에 있는 사이즈

    가슴둘레와 등길이가 있고 옵션으로 팔고 있는 사이즈만 남긴다.
    """
    labels = [row.label for row in rows]
    if len(set(labels)) != len(labels):
        raise SizeTableError("같은 사이즈가 두 번 나와요.")
    if not sold:
        raise SizeTableError("옵션 이름에 사이즈가 없어서 표와 이을 수 없어요.")
    kept, left_out = [], []
    for row in rows:
        if row.label not in sold:
            continue
        if row.chest[1] is None or row.back[1] is None:
            left_out.append(f"{row.label}: 가슴둘레나 등길이가 없음")
        elif strange := [part for part in PARTS if not _is_possible(part, getattr(row, part))]:
            left_out.append(f"{row.label}: 치수가 이상함({', '.join(strange)})")
        elif row.chest[1] < row.back[1] * LEAST_CHEST:
            left_out.append(f"{row.label}: 가슴둘레가 등길이보다 너무 작음")
        else:
            kept.append(row)
    if not kept:
        raise SizeTableError(" / ".join(["저장할 수 있는 사이즈가 없어요.", *left_out]))
    for part in PARTS:
        # 이름은 M, L인데 숫자가 줄어들면 줄이 밀렸거나 숫자를 잘못 읽었다
        ends = [value for row in kept if (value := getattr(row, part)[1]) is not None]
        if ends != sorted(ends):
            raise SizeTableError(f"사이즈가 커지는데 작아지는 치수가 있어요({part}).")
    if (order := _order([row.label for row in kept])) != sorted(order):
        raise SizeTableError("사이즈의 차례가 이상해요.")
    left_out += [f"{label}: 표에 없음" for label in sorted(sold - set(labels))]
    if measure_type == "garment":
        kept = [_one_number(row) for row in kept]
    return SizeTable(tuple(kept), measure_type), left_out


def table_text(table: SizeTable) -> str:
    """사람이 확인할 때 볼 글"""
    kind = "무엇을 잰 것인지 모름" if table.measure_type is None else "옷 치수"
    lines = [
        f"{row.label}: 목 {_show(row.neck)}, 가슴 {_show(row.chest)}, 등 {_show(row.back)}"
        for row in table.rows
    ]
    return "\n".join([f"[{kind}, cm]", *lines])


def _one_number(row: SizeRow) -> SizeRow:
    """옷 치수가 "35.3-37.3"처럼 범위면 작은 값만 쓴다.

    DB의 범위는 조여서 맞추는 옷이라는 뜻이고, 그런 옷인지 AI는 자주 잘못 안다. 그대로 넣으면
    가슴이 36cm인 강아지에게도 맞는다고 한다. 작은 값으로 재면 실제보다 작은 옷으로 볼 뿐,
    꽉 끼는 옷을 추천하지 않는다.
    """
    pairs = (getattr(row, part) for part in PARTS)
    return SizeRow(row.label, *((None, high if low is None else low) for low, high in pairs))


def _is_clothes_line(line: str | None) -> bool:
    return bool(line and _CLOTHES_LINE.search(line) and not _DOG_LINE.search(line))


def _is_possible(part: Part, value: tuple[float | None, float | None]) -> bool:
    least, most = POSSIBLE[part]
    return all(number is None or least <= number <= most for number in value)


def _order(labels: list[str]) -> list[float]:
    """크기를 아는 이름만 작은 것부터 큰 것까지의 차례로 바꾼다."""
    order: list[float] = []
    for label in labels:
        if many := re.fullmatch(r"(\d*)X([SL])", label):
            count = int(many[1] or 1)
            order.append(-count if many[2] == "S" else 4 + count)
        elif label in ("S", "SM", "M", "ML", "L"):
            order.append(("S", "SM", "M", "ML", "L").index(label) * 1.0)
    return order


def _show(value: tuple[float | None, float | None]) -> str:
    low, high = value
    if high is None:
        return "없음"
    return f"{high:g}" if low is None else f"{low:g}~{high:g}"
