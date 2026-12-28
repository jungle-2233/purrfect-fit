"""상품에 적힌 원료 글자를 나누고, 이름을 사전에서 찾는다. DB는 모른다.

알레르기 판정에 쓰이므로 짐작하지 않는다. 사전에 똑같은 이름이 없으면 모르는 원료로 남긴다.
"""

import re
import unicodedata
from collections.abc import Mapping
from typing import NamedTuple

OPEN = "([{（"
CLOSE = ")]}）"
# 뒤의 셋은 모양이 비슷한 가운뎃점(U+00B7, U+318D, U+30FB). 상품마다 다른 글자를 쓴다
SEPARATORS = ",，、;/\n·ㆍ・"

# 원료 사이의 마침표만 인식한다. 12.5%, 2.500IU, 영문 약어는 유지한다.
LIST_DOT = re.compile(r"(?:(?<=[가-힣%)）])|(?<=mg)|(?<=IU))\.(?=\s*(?:[가-힣]|L-))")
# 습식사료 표시에서 구분자가 생략된 단위와 다음 원료의 경계.
LABEL_BOUNDARY = re.compile(
    r"(?<=\))(?=채소\d)|(?<=%)(?=\s*(?:건조|연어유|비타민|미네랄|L-))"
    r"|(?<=mg)(?=\s*(?:아연|망간|글루코사민))|(?<=IU)(?=\s*비타민)"
    r"|(?<=미네랄) (?=건조 다시마)"
)
# 건조 원료의 환산 비율 표기에서만 수식어를 떼고 원문은 보존한다.
DRIED_GROUP = re.compile(r"\(건조([가-힣.]+?)\d+(?:\.\d+)?%에서\)")

PERCENT = re.compile(r"\d+(\.\d+)?\s*%")
# "상세페이지 참조", "원료 별도 표기"처럼 원료가 아니라 안내만 적힌 글
NOT_LISTED = re.compile(
    r"(원료|원재료|원재료명|성분|상품|제품|상세|페이지|정보|설명|이미지|사진|포장지|라벨|별도|하단|내|및)*"
    r"(참조|참고|별도표기)(바랍니다|하세요|해주세요)?\.?"
)

# --- 원산지와 손질 표시 ---
# 원료가 아니므로 이름에서 떼거나 통째로 뺀다. 관련 규칙은 모두 여기에 둔다.
COUNTRIES = (
    "한국|대한민국|북한|미국|캐나다|멕시코|브라질|아르헨티나|칠레|페루|에콰도르|우루과이|파라과이|콜롬비아"
    "|호주|뉴질랜드|중국|일본|대만|태국|베트남|인도네시아|인도|말레이시아|필리핀|미얀마|캄보디아"
    "|파키스탄|스리랑카|러시아|우크라이나|노르웨이|덴마크|스웨덴|핀란드|아이슬란드|영국|아일랜드|프랑스"
    "|독일|네덜란드|벨기에|스페인|포르투갈|이탈리아|오스트리아|스위스|폴란드|헝가리|체코|루마니아|불가리아"
    "|그리스|튀르키예|이집트|모로코|남아프리카공화국|남아공|세네갈|모리타니"
)
# "산"으로 끝나는 원산지. "터키"는 칠면조(turkey)일 수도 있어 "터키산"만 원산지로 본다
ORIGIN_WORD = rf"(국|국내|외국|수입|원양|터키|{COUNTRIES})산"
# 이름 전체가 원산지나 손질 표시인 것. 예: "호주", "국내산", "미국산 등", "정육"
NOT_INGREDIENT = re.compile(rf"({ORIGIN_WORD}|{COUNTRIES})등?|정육")
# "국내산 닭고기", "닭고기 국내산"처럼 이름 앞뒤에 붙은 원산지.
# 붙여 쓴 "산양"에서는 떼지 않는다. "뉴질랜드산양"은 뉴질랜드의 산양(염소)일 수 있어,
# "뉴질랜드산"을 떼면 염소를 양으로 잘못 읽는다
ORIGIN_AT_START = re.compile(rf"^{ORIGIN_WORD}(?!양)\s*")
ORIGIN_AT_END = re.compile(rf"\s*{ORIGIN_WORD}$")


def is_not_ingredient(name: str) -> bool:
    """normalize_name으로 정리한 이름 전체가 원산지나 손질 표시인지 본다."""
    return NOT_INGREDIENT.fullmatch(name) is not None


def drop_origin(text: str) -> str:
    """이름의 맨 앞과 맨 뒤에 붙은 원산지를 뗀다. 예: "호주산 소고기 30%" -> "소고기"

    normalize_name이 공백을 없애기 전에 뗀다. 공백이 없으면 "뉴질랜드산 양"(양)과
    "뉴질랜드 산양"(염소)이 같은 글자가 되어 구별할 수 없다.
    """
    text = PERCENT.sub("", unicodedata.normalize("NFC", text)).strip()
    return ORIGIN_AT_END.sub("", ORIGIN_AT_START.sub("", text))


class ReadIngredient(NamedTuple):
    """product_ingredients에 저장할 한 줄"""

    raw_name: str
    ingredient_code: str | None


def normalize_name(text: str) -> str:
    """ingredient_aliases.alias를 저장할 때와 찾을 때 함께 쓰는 이름 정리.

    유니코드 NFC, 비율과 모든 공백 제거, 영어 소문자. 예: "Chicken 30%" -> "chicken"
    """
    text = PERCENT.sub("", unicodedata.normalize("NFC", text))
    return re.sub(r"\s", "", text).lower()


def split_ingredients(raw: str) -> list[str]:
    """괄호 밖의 쉼표 등에서만 나눈다. "육류(닭, 오리) 50%, 감자" -> ["육류(닭, 오리) 50%", "감자"]

    원료가 적혀 있지 않으면 빈 목록을 돌려준다.
    """
    items = [""]
    depth = 0
    for i, char in enumerate(raw):
        if depth == 0 and LABEL_BOUNDARY.match(raw, i):
            items.append("")
        if char in OPEN:
            depth += 1
        elif char in CLOSE:
            depth = max(0, depth - 1)
        if depth == 0 and (char in SEPARATORS or LIST_DOT.match(raw, i)):
            items.append("")
        else:
            items[-1] += char
    names = [item.strip() for item in items if item.strip()]
    if all(NOT_LISTED.fullmatch(normalize_name(name)) for name in names):
        return []
    return names


def names_in(raw_name: str) -> list[str]:
    """원료 하나의 괄호 안팎에 적힌 이름을 모두 꺼내 정리한다. 원산지는 뺀다."""
    pieces = [""]
    depth = 0
    raw_name = DRIED_GROUP.sub(r"(\1)", raw_name)
    for i, char in enumerate(raw_name):
        if char in OPEN:
            depth += 1
            pieces.append("")
        elif char in CLOSE:
            depth = max(0, depth - 1)
            pieces.append("")
        elif char in SEPARATORS or LIST_DOT.match(raw_name, i) or (depth > 0 and char == ":"):
            pieces.append("")
        else:
            pieces[-1] += char
    # 원산지를 떼면 "미국산 등"은 "등"만 남으므로, 떼기 전에도 확인한다
    pieces = [piece for piece in pieces if not is_not_ingredient(normalize_name(piece))]
    names = [normalize_name(drop_origin(piece)) for piece in pieces]
    return [name for name in names if name and not is_not_ingredient(name)]


def read_ingredients(raw: str, aliases: Mapping[str, str]) -> list[ReadIngredient]:
    """원료 글자 -> 저장할 줄들. aliases는 {정리한 이름: 원료 코드}

    원료 하나에서 찾은 코드마다 한 줄이다. 사전에 없는 이름이 섞여 있으면 모르는 원료가 숨지 않게
    코드가 None인 줄을 하나 더 만든다.
    """
    rows = []
    for raw_name in split_ingredients(raw):
        codes = [aliases.get(name) for name in names_in(raw_name)] or [None]
        found = list(dict.fromkeys(code for code in codes if code is not None))
        rows += [ReadIngredient(raw_name, code) for code in found]
        if None in codes:
            rows.append(ReadIngredient(raw_name, None))
    return rows
