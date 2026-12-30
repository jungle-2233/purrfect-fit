from types import SimpleNamespace
from uuid import uuid4

from app.recommendations import agent


def test_existing_item_focus_uses_only_unique_visible_targets():
    item = SimpleNamespace(product_id=uuid4(), name="여행 담요", bucket="recommended")
    blanket = SimpleNamespace(key="request:1", label="담요", cards=[item])
    coat = SimpleNamespace(key="request:2", label="패딩", cards=[])
    stock = SimpleNamespace(key="stock", label="대체", cards=[])
    rows = [blanket, coat, stock]

    def resolve(hint):
        return agent._panel_target(rows, agent.ShoppingAnswer(action="reply", panel_target=hint),
                                   searched_key=None)

    assert resolve(None) is None
    assert resolve({"key": "request:1"}) is None
    assert resolve("대체") is None
    assert resolve("없는 상품") is None
    assert resolve("전체").key == "all"
    assert resolve("패딩").key == coat.key
    assert resolve(item.name).product_id == item.product_id
    assert agent._panel_target(rows, agent.ShoppingAnswer(action="results"), blanket.key,
                               {item.product_id}).product_id == item.product_id
    assert agent._panel_target(rows, agent.ShoppingAnswer(action="results"), "gone") is None
    coat.cards.append(item)
    assert resolve(item.name) is None
