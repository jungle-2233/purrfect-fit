from dataclasses import replace
from uuid import uuid4

import pytest

from app.pets.schemas import PetRead
from app.recommendations.ports import build_shopping_ports
from app.recommendations.suitability.categories import registry
from app.recommendations.suitability.checks.traits import match_traits
from app.recommendations.suitability.contracts import (
    AllergyResult,
    CategoryEvidence,
    CategoryPolicy,
)
from app.recommendations.suitability.evaluator import SHOPPING_POLICY, evaluate_products


def test_registered_policy_cannot_clear_exclusions(db, monkeypatch, make_record):
    def inspect(record, size, dislikes, requested_tags):
        matched = match_traits(record, ["lightweight"])
        return CategoryEvidence(reasons=matched)

    monkeypatch.setitem(registry.POLICIES, "toy", CategoryPolicy(inspect=inspect))
    toy = make_record("toy", ["lightweight"])
    other = make_record("outdoor", ["lightweight"])
    args = dict(products=[toy, other], pet=PetRead(pet_id=uuid4(), name="콩이"),
                policy=SHOPPING_POLICY, ports=build_shopping_ports(db))
    result = evaluate_products(**args)
    assert {item.category: item.reasons for item in result.recommended} == {
        "toy": ["lightweight"], "outdoor": [],
    }

    blocked = replace(args["ports"], judge_allergy=lambda *_: AllergyResult("has", reason="제한"))
    result = evaluate_products(**{**args, "ports": blocked})
    assert len(result.excluded) == 2
    assert all(item.is_safety_conflict and not item.reasons for item in result.excluded)


@pytest.mark.parametrize("check", ["judge_size", "judge_allergy"])
def test_judgment_failure_propagates_only_in_shopping(db, check, make_record):
    def fail(*args):
        raise RuntimeError("판정 장애")

    ports = replace(build_shopping_ports(db), **{check: fail})
    record = make_record("clothes" if check == "judge_size" else "snack")
    args = dict(products=[record], pet=PetRead(pet_id=uuid4(), name="콩이"), ports=ports)
    result = evaluate_products(**args)
    assert "일시적으로 실패" in result.needs_check[0].reasons[0]
    with pytest.raises(RuntimeError, match="판정 장애"):
        evaluate_products(**args, policy=SHOPPING_POLICY)
