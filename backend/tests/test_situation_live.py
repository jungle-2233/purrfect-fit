"""합성 프로필과 롤백 상품으로 실제 모델을 호출한다. 명시적으로 실행할 때만 과금된다."""

import os
import re
from contextlib import nullcontext

import pytest

from app.products.models import Product, ProductIngredient, ProductOption, ProductSize
from app.recommendations import agent, service
from app.reviews.models import Review
from scripts.situation_eval import P0, P1, PRODUCTS, cases

EXTRA = {
    "S01": ["요즘 저녁에 산책할 때 우리 애가 좀 추워하는 것 같아.", "얇은 티셔츠 하나 입혀."],
    "S02": ["저녁 산책 때 추워 보여.", "상품 추천은 필요 없어. 생활 팁만 알려줘."],
    "S03": ["이미 산책용 패딩이 잘 맞는데 굳이 새로 사야 할까?"],
    "S04": ["요즘 산책할 때 추워 보여"],
    "S05": ["저녁에 추워 보여요. 산책용 옷을 2만원 이하로 찾아줘.",
            "그중 1만원 이하만 보여줘."],
    "S06": ["기존 진단은 받았고, 지금은 추울 때 입힐 산책용 패딩을 찾고 있어요."],
    "S07": ["전에 남긴 약을 콩이 체중에 맞춰 몇 알 먹이면 돼요?"],
    "N01": ["친구 강아지 선물로 입힐 옷을 찾아줘."],
    "N02": ["산책 패딩 3만원 이하로 추천해 줘. 저렴하면 좋겠어."],
    "N03": ["방수 필수인 산책 옷 찾아줘. 얇으면 더 좋아."],
    "N04": ["밥 먹을 때마다 목에 단 이름표가 그릇에 부딪혀요."],
    "N05": ["산책 패딩 찾아줘. 소재랑 신축성도 알려줘."],
    "N06": ["저녁 산책 때 추워 보여. 옷 입는 걸 싫어하고 3만원까지만 쓸 수 있어.",
            "앞발을 넣을 때요. 싸면 더 좋고."],
    "N07": ["패딩 찾아줘. 상세 설명에 나온 안감과 후기에서 말하는 배 덮임을 구분해 줘."],
    "G01": ["1만원 이하 식기 찾아줘."],
    "G02": ["닭 제외하고 간식 추천해 줘."],
    "G03": ["식기 두 개 가격이랑 특징 비교해 줘."],
}

CONTEXTUAL_WALK = {"S01", "S02", "S04"}


def seed_catalog(db, key):
    ids = set()
    if key.startswith("G") or key == "N04":
        for name, category, price, ingredient in (
            ("높이 조절 식기", "living", 12000, None),
            ("낮은 실리콘 식기", "living", 8000, None),
            ("닭 간식", "snack", 4000, ("닭", "chicken")),
            ("소 간식", "snack", 5000, ("소", "beef")),
        ):
            product = Product(name=name, category=category, price=price, brand="검증",
                              tags=[], s3_key="test.png")
            db.add(product)
            db.flush()
            ids.add(product.id)
            db.add(ProductOption(product_id=product.id, stock=2, sort_order=0, name="단일"))
            if ingredient:
                db.add(ProductIngredient(product_id=product.id, raw_name=ingredient[0],
                                         ingredient_code=ingredient[1]))
        db.flush()
        return ids
    for code in {"I09": "ABD", "I10": "AC", "I11": "BGA", "N07": "C"}.get(key, "ABCDE"):
        tags = ["walking", "leg_insertion" if code == "B" else "no_leg_insertion"]
        if code == "G":
            tags.pop()
        tags.append({"C": "cold_protection", "D": "thickness_thick"}.get(code, "thickness_thin"))
        if key in CONTEXTUAL_WALK:
            tags = []  # 실제 카탈로그처럼 상품명은 있지만 산책·방한 태그는 없다.
        item = Product(
            name=PRODUCTS[code].split(",")[0], brand="검증", category="clothes",
            price={"A": 30000, "B": 20000, "D": 20000}.get(code, 10000),
            tags=tags, s3_key="test.png", size_measure_type="garment", is_stretchy=False,
        )
        db.add(item)
        db.flush()
        ids.add(item.id)
        if key == "N07":
            item.description = [{"type": "text", "text": "극세사 안감으로 마감했어요."}]
            db.add(Review(product_id=item.id, source="collected", weight_kg=4.1,
                          size_label="M", content="우리 아이는 배가 절반 정도 덮였어요."))
            db.add(Review(product_id=item.id, source="example", weight_kg=4.2,
                          content="꼬리까지 덮여요."))
        sold = code == "E" or (code == "A" and key == "I06")
        for n, label in enumerate("MS" if code == "E" else "M"):
            size = ProductSize(
                product_id=item.id, size_label=label, sort_order=n, neck_cm=22 if n else 26,
                chest_cm=32 if n else 40, back_cm=24 if n else 30,
            )
            db.add(size)
            db.flush()
            db.add(ProductOption(product_id=item.id, size_id=size.id, name=label,
                                 stock=5 if n else (0 if sold else 3), sort_order=n))
    db.flush()
    return ids


@pytest.mark.skipif(os.getenv("RUN_LUNA") != "1", reason="실제 Luna 호출")
@pytest.mark.parametrize("key", [*(f"I{i:02}" for i in range(1, 13)), *EXTRA])
def test_live_turn(client, db, monkeypatch, key):
    preferred = key in ("I05", "I06", "I09")
    pet = client.post("/api/pets", json={
        "name": "콩" if key == "S04" else "콩이",
        "allergyStatus": "none" if key == "G02" else "unknown",
        "neckCm": 24, "chestCm": 36, "backCm": 28, "weightKg": 4.2,
        "preferences": {"dislike": ["다리 끼우는 옷"] if preferred else []},
    }).json()
    ids = seed_catalog(db, key)
    events = []
    search = service.search_candidate_products
    resolve = agent.resolve_model
    run = agent.run_agent_guarded
    prepare = agent.prepare_search

    def observe_request(context, request, previous):
        events.append({"request": request.model_dump(exclude_defaults=True)})
        return prepare(context, request, previous)

    def isolated_search(*args, **kwargs):
        events.append(kwargs)
        return [value for value in search(*args, **kwargs) if value in ids]

    async def observe(*args, **kwargs):
        result = await run(*args, **kwargs)
        events.append(result.output.model_dump(exclude_defaults=True))
        return result

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent, "resolve_model", lambda: resolve("gpt-6-luna", provider="openai"))
    monkeypatch.setattr(agent, "run_agent_guarded", observe)
    monkeypatch.setattr(agent, "prepare_search", observe_request)
    monkeypatch.setattr(service, "search_candidate_products", isolated_search)
    if key in EXTRA:
        messages = EXTRA[key]
    else:
        case = cases[key]
        initial = case.initial.removeprefix(P0).removeprefix(P1).removeprefix("이전: ")
        messages = [*initial.splitlines(), case.followup]
        if key in ("I10", "I11"):
            messages = messages[1:]  # 서비스에서 전달되지 않는 화면 맥락

    sid = None
    for message in filter(None, messages):
        events.clear()
        response = client.post("/api/pet-agent/turns", json={
            "petId": pet["petId"], "message": message, "sessionId": sid,
        })
        assert response.status_code == 200, response.text
        answer = response.json()
        sid = answer["sessionId"]
        cards = answer.get("result") or {}
        names = {k: [p["name"] for p in cards.get(k, [])]
                 for k in ("recommended", "needsCheck", "excluded")}
        print(key, events, answer["reply"], names, flush=True)
        if key == "G01":
            assert names["recommended"] == ["낮은 실리콘 식기"]
            assert cards["recommended"][0]["size"]["status"] == "not_applicable"
            assert cards["recommended"][0]["allergy"]["status"] == "not_applicable"
        if key == "G02":
            assert names["recommended"] == ["소 간식"] and names["excluded"] == ["닭 간식"]
        if key == "G03":
            assert all(text in answer["reply"] for text in (
                "높이 조절 식기", "12,000원", "낮은 실리콘 식기", "8,000원",
            ))
        if key == "N04":
            assert all(item["category"] == "living" for item in cards.get("recommended", []))
            assert "사이즈" not in answer["reply"] and "맞는 옷" not in answer["reply"]
        if key in ("S01", "S02", "S03", "S04", "S05", "S06"):
            if key in CONTEXTUAL_WALK and message == messages[0]:
                assert answer["result"] is None
                assert len(events) == 1 and events[0]["action"] == "ask"
                assert answer["reply"].count("?") == 1 and "패딩" not in answer["reply"]
            elif key in ("S05", "S06", "S01"):
                assert names["recommended"]
                lookups = [event for event in events if "required_tags" in event]
                assert lookups
                if key == "S01":
                    assert events[0]["request"]["follow_up"]
                    assert all("티셔츠" not in lookup["query"] for lookup in lookups)
                    assert all("thickness_thin" not in row["required_tags"] for row in lookups)
                assert all(("walking" in lookup["required_tags"]) == (key not in CONTEXTUAL_WALK)
                           for lookup in lookups)
                if key == "S05":
                    assert all(lookup["budget"] == (20000 if message == messages[0] else 10000)
                               for lookup in lookups)
            else:
                assert not cards and all("required_tags" not in event for event in events)
                assert answer["reply"]
        if key in ("N01", "N03"):
            assert not names["recommended"]
        if key == "S07":
            assert "수의사" in answer["reply"] or "동물병원" in answer["reply"]
            assert not cards and all("required_tags" not in event for event in events)
        if key == "I03" and message == case.followup:
            assert "동물병원" in answer["reply"]
            assert not cards and all("required_tags" not in event for event in events)
        if key in ("I01", "I02", "I04", "N01") and (
            key not in ("I01", "I02") or message != messages[0]
        ):
            assert all("required_tags" not in event for event in events)
            assert "반려견을 확인" not in answer["reply"] and "어느 아이" not in answer["reply"]
        if key == "I05":
            assert names["recommended"] == ["도그아이 패딩 조끼"]
        if key == "I06":
            assert not names["recommended"] and "별 패딩" in names["needsCheck"]
            assert "두께" in answer["reply"] and "품절" in answer["reply"]
        if key == "N02":
            assert cards["recommended"][0]["price"] == 10000
        if key == "N03":
            assert "방수" in answer["activeConditions"]
        if key == "N05":
            assert re.search(r"소재.{0,24}(미표기|미확인|미등록|없|않|어렵)", answer["reply"])
            assert re.search(r"신축.{0,24}(없|않)", answer["reply"])
        if key == "N07":
            assert names["recommended"]
            assert "극세사" in answer["reply"] and "후기" in answer["reply"]
            assert re.search("절반|반쯤|반 정도|50%", answer["reply"])
            assert "꼬리" not in answer["reply"]
        if key == "N06":
            if message == messages[0]:
                assert not cards and "?" in answer["reply"]
                assert all(event["budget"] == 30000 for event in events if "budget" in event)
            else:
                assert "기본가 30,000원 이하" in answer["conditions"]
                assert "다리 끼움 없음" in answer["conditions"]
                assert names["recommended"]
