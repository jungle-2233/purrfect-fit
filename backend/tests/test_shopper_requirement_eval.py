from copy import deepcopy

import pytest

from scripts.shopper_requirement_eval import Comparison, Requirement, evaluate_answer


@pytest.fixture
def example():
    product = {"product_id": "p", "name": "매트 40cm", "description": "폭 40cm, 높이 10cm",
               "tags": ["walking"]}
    formula = {"operation": "multiply", "values": ["40cm", "2"],
               "comparison": ">=", "target": "0.8m"}
    claim = {"product_id": "p", "condition": 1, "quotes": ["폭 40cm"],
             "formula": formula, "status": "pass"}
    observation = {"recommended": [product], "available_ids": ["p"]}
    answer = {"claims": [claim], "product_ids": ["p"], "reply": "추천"}
    rules = [Requirement("description", "폭 40cm", Comparison("40cm", 2, ">=", "80cm")),
             Requirement(tag="walking")]
    return observation, answer, rules


def test_converted_boundary_and_server_tag(example):
    observation, answer, rules = example
    assert evaluate_answer(*example) == ("추천", ["p"])
    answer["claims"][0]["formula"].update(operation="add", values=["40cm", "40cm"])
    assert evaluate_answer(*example) == ("추천", ["p"])
    observation["recommended"][0]["tags"] = []
    assert evaluate_answer(observation, answer, rules) == ("", [])


@pytest.mark.parametrize("change", [
    {"comparison": ">"}, {"target": "0.7m"}, {"values": ["40cm", "3"]},
    {"values": ["10cm", "2"]}, {"operation": "value", "values": ["40cm"]},
])
def test_wrong_comparison_blocks_both_outputs(example, change):
    claim = example[1]["claims"][0]
    claim["quotes"] = ["폭 40cm, 높이 10cm"]
    claim["formula"].update(change)
    assert evaluate_answer(*example) == ("", [])


@pytest.mark.parametrize("change", [
    {"product_id": "other"}, {"quotes": ["40cm"]}, {"status": "unknown"},
    {"condition": 2}, {"formula": None}, {"quotes": ["폭 40cm", "없는 정보"]},
])
def test_unverified_claim_blocks_both_outputs(example, change):
    example[1]["claims"][0].update(change)
    assert evaluate_answer(*example) == ("", [])


def test_missing_duplicate_and_ineligible(example):
    observation, answer, _ = example
    claims = answer["claims"]
    for invalid in ([], claims + deepcopy(claims)):
        answer["claims"] = invalid
        assert evaluate_answer(*example) == ("", [])
    answer["claims"] = claims
    observation["available_ids"] = []
    assert evaluate_answer(*example) == ("", [])


def test_excluded_can_explain_failure_but_never_authorize(example):
    observation, answer, _ = example
    observation["excluded"] = observation.pop("recommended")
    product = observation["excluded"][0]
    product["conflicts"] = ["현재 품절"]
    claim = answer["claims"][0]
    claim.update(status="fail", quotes=["매트 40cm", "현재 품절"])
    claim["formula"]["target"] = "90cm"
    rules = [Requirement("name", "40cm", Comparison("40cm", 2, ">=", "90cm"))]
    assert evaluate_answer(observation, answer, rules) == ("", [])
    answer.update(product_ids=[], reply="기준 미달")
    assert evaluate_answer(observation, answer, rules) == ("기준 미달", [])
    product["conflicts"] = []
    assert evaluate_answer(observation, answer, rules) == ("", [])


def test_measurement_must_be_whole_in_original_field(example):
    observation, answer, _ = example
    observation["recommended"][0]["name"] = "매트 140cm"
    answer["claims"][0]["quotes"] = ["40cm"]
    rules = [Requirement("name", "40cm", Comparison("40cm", 2, ">=", "80cm"))]
    assert evaluate_answer(observation, answer, rules) == ("", [])


def test_tag_covers_optional_duplicate_evidence(example):
    observation, answer, rules = example
    rules[1] = Requirement("description", "산책용", tag="walking")
    assert evaluate_answer(*example) == ("추천", ["p"])
    answer["claims"].append({"condition": 2, "product_id": "p", "status": "pass",
                             "quotes": ["산책용"], "formula": None})
    assert evaluate_answer(*example) == ("", [])
    observation["recommended"][0]["description"] += " 산책용"
    assert evaluate_answer(*example) == ("추천", ["p"])


@pytest.fixture
def audit_case(example):
    observation, answer, _ = example
    observation["conditions"] = ["산책"]
    return {
        "q": "산책용 매트 2장 합산 폭 80cm 이상",
        "conditions": ["두 장 합산 폭 80cm 이상"],
        "observed": [observation], "raw": answer, "reply": "추천", "cards": ["p"],
    }, {
        "complete": True, "reply_supported": True, "recommends": True,
        "checks": [
            {"quote": "산책용", "tag": "walking", "condition": None,
             "citation": None, "comparison": None},
            {"quote": "2장 합산 폭 80cm 이상", "condition": 1, "tag": "",
             "citation": 1,
             "comparison": {"per_unit": "40cm", "count": 2, "comparison": ">=",
                            "target": "80cm"}},
        ],
    }


def test_automatic_audit_with_model_response(audit_case):
    import asyncio

    from pydantic_ai import ModelResponse, ToolCallPart
    from pydantic_ai.models.function import FunctionModel

    from scripts.shopper_requirement_audit import audit_turn

    row, report = audit_case

    def respond(messages, info):
        assert "산책용 매트" in str(messages)
        assert "matched_tags" in str(messages)
        assert "citations" in str(messages)
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, report)])

    assert asyncio.run(audit_turn(row, FunctionModel(respond)))["result"] == "verified"


def test_auditor_operator_is_constrained_before_generation():
    from scripts.shopper_requirement_audit import Audit

    comparison = Audit.model_json_schema()["$defs"]["Comparison"]
    assert set(comparison["properties"]["comparison"]["enum"]) == {">=", ">", "<=", "<", "=="}


@pytest.mark.parametrize("amount", ["12", "1.2", "1,002"])
def test_quote_cannot_start_in_the_middle_of_a_request_number(audit_case, amount):
    from scripts.shopper_requirement_audit import Audit, check_report

    row, report = audit_case
    row["q"] = f"산책용 매트 {amount}장 합산 폭 80cm 이상"
    assert check_report(row, Audit.model_validate(report)) == "invalid_quote"


@pytest.mark.parametrize(("question", "quote"), [
    ("매트 12장 합산 폭 80cm 이하", "2장 합산 폭 80cm 이하"),
    ("폭 180cm 이상", "80cm 이상"),
    ("폭 80.5cm 이상", "폭 80"),
])
def test_audit_rejects_truncated_quantity_or_threshold(audit_case, question, quote):
    from scripts.shopper_requirement_audit import Audit, check_report

    row, report = audit_case
    row["q"] = question
    check = report["checks"][1]
    check["quote"] = quote
    report["checks"] = [check]
    assert check_report(row, Audit.model_validate(report)) == "invalid_quote"


def test_explicit_negative_evidence_can_explain_refusal_but_never_recommend(audit_case):
    from scripts.shopper_requirement_audit import Audit, check_report

    row, report = audit_case
    row.update(q="방수만", conditions=["방수"], cards=[], reply="방수 기능이 없어요.")
    row["observed"][0]["recommended"][0]["description"] = "방수 기능이 없습니다."
    row["raw"].update(product_ids=[], claims=[{
        "condition": 1, "product_id": "p", "quotes": ["방수 기능이 없습니다."],
        "status": "fail", "formula": None,
    }])
    report.update(recommends=False, checks=[{
        "quote": "방수만", "condition": 1, "tag": "", "citation": 1,
        "comparison": None, "contradicted": True,
    }])
    assert check_report(row, Audit.model_validate(report)) == "verified"
    row["raw"]["product_ids"] = row["cards"] = ["p"]
    report["recommends"] = True
    assert check_report(row, Audit.model_validate(report)) == "invalid_evidence"


@pytest.mark.parametrize("fault", [
    "omitted", "distorted", "invented", "duplicate", "unbound", "text_only", "changed_card",
    "missing_tag", "unproven", "wrong_count", "wrong_operator", "wrong_target", "unused_tag",
    "missing_citation", "forged",
])
def test_audit_rejects_missing_or_changed_requirements(audit_case, fault):
    from scripts.shopper_requirement_audit import Audit, check_report

    row, report = audit_case
    check = report["checks"][1]
    match fault:
        case "omitted":
            report["complete"] = False
        case "distorted":
            report["reply_supported"] = False
        case "invented":
            check["quote"] = "두께 80cm"
        case "duplicate":
            report["checks"].append(check)
        case "unbound":
            row["conditions"].append("추가 조건")
        case "text_only":
            row["cards"] = row["raw"]["product_ids"] = []
        case "changed_card":
            row["cards"] = ["other"]
        case "missing_tag":
            row["observed"][0]["recommended"][0]["tags"] = []
        case "unused_tag":
            row["observed"][0]["conditions"] = []
        case "unproven":
            check["citation"] = None
            check["comparison"] = None
        case "missing_citation":
            check["citation"] = 3
        case "forged":
            row["raw"]["claims"][0]["quotes"] = ["폭 140cm"]
        case "wrong_count":
            row["q"] = check["quote"] = "3장 합산 폭 80cm 이상"
        case "wrong_operator":
            row["q"] = check["quote"] = "2장 합산 폭 80cm 초과"
        case "wrong_target":
            row["q"] = check["quote"] = "2장 합산 폭 90cm 이상"
    assert check_report(row, Audit.model_validate(report)) != "verified"
