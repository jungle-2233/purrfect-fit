from dataclasses import replace
from uuid import uuid4

from app.pets.schemas import PetRead
from app.recommendations.ports import build_shopping_ports
from app.recommendations.suitability import evaluator
from app.recommendations.suitability.categories import clothing
from app.recommendations.suitability.contracts import SizeResult


def test_only_clothing_policy_can_allow_loose_boundary(monkeypatch, db, make_record):
    clothes = make_record("clothes")
    harness = make_record("outdoor", ["harness"])
    boundary = SizeResult(
        status="ambiguous", loose_only=True, availability="available", reason="가슴 여유",
    )
    ports = replace(build_shopping_ports(db), judge_size=lambda record, pet: boundary)

    def evaluate():
        return evaluator.evaluate_products(
            products=[clothes, harness], pet=PetRead(pet_id=uuid4(), name="콩이"),
            ports=ports, policy=evaluator.SHOPPING_POLICY, include_ambiguous=True,
        )

    initial = evaluate()
    assert [item.category for item in initial.recommended] == ["clothes"]
    assert initial.recommended[0].warnings == ["사이즈 애매: 가슴 여유"]
    assert [item.category for item in initial.needs_check] == ["outdoor"]

    monkeypatch.setattr(clothing, "allows_boundary", lambda size: False)
    changed = evaluate()
    assert not changed.recommended
    assert initial.needs_check[0] in changed.needs_check
