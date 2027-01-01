"""단일 상품 실험용 재채점. 원문에서 독립적으로 표시한 조건·근거를 기준으로 삼는다."""

import operator
import re
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

_UNITS = {"kg": ("mass", 1000), "g": ("mass", 1), "m": ("length", 1000),
          "cm": ("length", 10), "mm": ("length", 1)}
_COMPARE = {">=": operator.ge, ">": operator.gt, "<=": operator.le,
            "<": operator.lt, "==": operator.eq}


def _measure(text: str) -> tuple[str, Decimal] | None:
    match = re.fullmatch(r"([0-9]{1,8}(?:\.[0-9]{1,5})?)\s*(kg|g|cm|mm|m)", text)
    if not match:
        return None
    dimension, factor = _UNITS[match[2]]
    return dimension, Decimal(match[1]) * factor


@dataclass(frozen=True)
class Comparison:
    """단위당 측정값과 사용자 수량으로 합계를 독립 계산한다."""

    per_unit: str
    count: int
    comparison: Literal[">=", ">", "<=", "<", "=="]
    target: str

    def accepts(self, formula: dict, status: str) -> bool:
        unit = _measure(self.per_unit)
        target = _measure(self.target)
        if not unit or not target or unit[0] != target[0] or self.count < 1:
            return False
        if (self.comparison not in _COMPARE or formula.get("comparison") != self.comparison
                or _measure(formula.get("target", "")) != target):
            return False

        values = formula.get("values", [])
        match formula.get("operation"):
            case "value":
                valid = self.count == 1 and values == [self.per_unit]
            case "add":
                valid = self.count == 2 and values == [self.per_unit, self.per_unit]
            case "multiply":
                valid = sorted(values) == sorted([self.per_unit, str(self.count)])
            case _:
                return False

        passed = _COMPARE[self.comparison](unit[1] * self.count, target[1])
        return valid and status == ("pass" if passed else "fail")


@dataclass(frozen=True)
class Requirement:
    """태그만으로 확인되거나, 지정한 필드의 근거가 필요하다. 둘 다 없으면 미확인."""

    field: str = ""
    evidence: str = ""
    comparison: Comparison | None = None
    tag: str = ""
    contradicted: bool = False

    def accepts(self, product: dict, claim: dict) -> bool:
        quotes = claim["quotes"]
        formula = claim["formula"]
        if not self.field:
            return not self.tag and claim["status"] == "unknown" and not quotes and formula is None

        fields = {key: product.get(key) or "" for key in ("name", "description", "raw_materials")}
        sources = [*fields.values(), *product.get("conflicts", [])]
        if any(not q.strip() or not any(q in source for source in sources) for q in quotes):
            return False
        if not self.evidence or not any(
            self.evidence in q and q in fields.get(self.field, "") for q in quotes
        ):
            return False

        if not self.comparison:
            expected = "fail" if self.contradicted else "pass"
            return formula is None and claim["status"] == expected
        if formula is None or not self.comparison.accepts(formula, claim["status"]):
            return False
        # 짧게 인용한 숫자가 실제 필드에서 더 긴 수의 일부일 수 있다.
        value = self.comparison.per_unit
        source = fields[self.field]
        for match in re.finditer(re.escape(self.evidence), source):
            offset = self.evidence.find(value)
            if offset < 0:
                return False
            start = match.start() + offset
            if re.compile(rf"(?<![\d.]){re.escape(value)}(?![\d.a-zA-Z])").match(source, start):
                return True
        return False


def evaluate_answer(
    observation: dict, answer: dict, requirements: list[Requirement],
) -> tuple[str, list[str]]:
    """대조에 실패하면 문장과 선택을 함께 폐기한다. 다품목·자유 문장 의미 검증은 제외."""
    blocked = ("", [])
    products = [p for bucket in ("recommended", "needs_check", "excluded")
                for p in observation.get(bucket, [])]
    if len(products) != 1 or not requirements or answer.get("item_picks"):
        return blocked

    product = products[0]
    pid = product["product_id"]
    claims = answer["claims"]
    indexed = {claim["condition"]: claim for claim in claims}
    if len(indexed) != len(claims) or any(c["product_id"] != pid for c in claims):
        return blocked
    for index, rule in enumerate(requirements, 1):
        if rule.tag and rule.tag not in product.get("tags", []):
            return blocked
        if rule.tag and not rule.comparison and index not in indexed:
            continue
        if index not in indexed or not rule.accepts(product, indexed.pop(index)):
            return blocked
    if indexed:
        return blocked

    selected = answer["product_ids"]
    if selected and (
        selected != [pid] or product not in observation.get("recommended", [])
        or pid not in observation["available_ids"] or product.get("is_sold_out")
        or any(c["status"] != "pass" for c in claims)
    ):
        return blocked
    return answer["reply"], selected
