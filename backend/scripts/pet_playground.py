"""backend에서 uv run python -m scripts.pet_playground [--stock] 실행."""

import argparse
import asyncio
import json
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from time import monotonic
from uuid import UUID, uuid4

from fastapi import HTTPException
from pydantic import ValidationError
from pydantic_ai import ModelResponse, capture_run_messages
from pydantic_ai.models import Model
from pydantic_ai.models.openai import OpenAIResponsesModelSettings
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.ai import AiCallError, close_shared_models, resolve_model
from app.core.db import engine, import_models
from app.pets.models import Pet
from app.products.models import Product, ProductOption
from app.recommendations import agent
from app.recommendations.io import chat_store
from app.recommendations.policies.stock_replacement.candidates import StockSearch
from app.recommendations.schemas import ShoppingTurnRequest, TableSelection

PLAYGROUND_MODEL = "gpt-6.1-terra"
PLAYGROUND_SETTINGS = OpenAIResponsesModelSettings(
    openai_reasoning_effort="low", parallel_tool_calls=True,
)


def trace_messages(messages):
    """과거 대화·프로필·시스템 지시를 건너뛰고 이번 모델 호출만 기록한다."""
    events = []
    responses = []
    calls = []
    started = None
    for message in messages:
        if isinstance(message, ModelResponse):
            responses.append(message)
            # 저장된 요청과 응답의 시각 차이. 네트워크 대기를 포함하며 추론 시간과 다르다.
            duration = (message.timestamp - started).total_seconds() if started else None
            calls.append({
                "elapsed_ms": round(duration * 1000) if duration is not None and duration >= 0
                else None,
                "tools": [p.tool_name for p in message.parts if p.part_kind == "tool-call"],
                "reasoning_tokens": message.usage.output_reasoning_tokens,
                "output_tokens": message.usage.output_tokens,
                "input_tokens": message.usage.input_tokens,
                "cache_read_tokens": message.usage.cache_read_tokens,
            })
            started = None
        else:
            started = message.timestamp
        for part in message.parts:
            if part.part_kind == "user-prompt":
                events.clear()
                responses.clear()
                calls.clear()
            elif part.part_kind == "tool-call":
                events.append({"kind": part.part_kind, "name": part.tool_name, "args": part.args})
            elif part.part_kind in ("tool-return", "retry-prompt"):
                events.append({"kind": part.part_kind, "name": part.tool_name,
                               "content": part.content})

    return {
        "events": events, "requests": len(responses),
        "model_calls": calls,
        "reasoning_tokens": sum(call["reasoning_tokens"] for call in calls),
        "model": responses[-1].model_name if responses else None,
        "input_tokens": sum(m.usage.input_tokens for m in responses),
        "cache_read_tokens": sum(m.usage.cache_read_tokens for m in responses),
        "output_tokens": sum(m.usage.output_tokens for m in responses),
    }


@dataclass
class Playground:
    user_id: UUID
    pet_id: UUID
    path: Path
    session_id: UUID | None = None
    choices: dict[str, TableSelection] = field(default_factory=dict)
    model: Model | None = None

    def record(self, entry):
        entry["time"] = datetime.now(UTC).isoformat()
        entry["session_id"] = self.session_id
        with self.path.open("a", encoding="utf-8") as log:
            log.write(json.dumps(entry, ensure_ascii=False, default=str) + "\n")

    def __post_init__(self):
        self.path.touch(mode=0o600, exist_ok=False)

    async def send(self, text: str):
        selection = self.choices.get(text)
        entry = {"message": text, "selection": selection.model_dump() if selection else None}
        start = monotonic()
        with capture_run_messages() as messages:
            try:
                payload = ShoppingTurnRequest(
                    pet_id=self.pet_id, session_id=self.session_id,
                    message=text, selection=selection,
                )
                entry["reasoning_effort"] = PLAYGROUND_SETTINGS["openai_reasoning_effort"]
                with agent.shopper.override(model_settings=PLAYGROUND_SETTINGS):
                    answer = await agent.run_shopping_turn(self.user_id, payload, model=self.model)
                self.session_id = answer.session_id
                entry["response"] = answer.model_dump(mode="json", by_alias=True)
                self.display(answer)
                chat = await chat_store.load_chat(self.user_id, self.pet_id, self.session_id)
                entry["state"] = {k: v for k, v in chat.metadata.items() if k != "expires_at"}
            except (AiCallError, HTTPException, ValidationError) as exc:
                entry["error"] = (getattr(exc, "code", None) or getattr(exc, "status_code", None)
                                  or type(exc).__name__)
                print(f"처리하지 못했어요 ({entry['error']}).")
            except Exception as exc:
                entry["error"] = type(exc).__name__
                raise
            finally:
                entry["elapsed_ms"] = round((monotonic() - start) * 1000)
                trace = trace_messages(messages)
                self.record({**entry, **trace})
                print(f"진단 › 전체 {entry['elapsed_ms']}ms · 모델 응답 {trace['requests']}회"
                      f" · 추론 {trace['reasoning_tokens']}토큰")
                for call in trace["model_calls"]:
                    ms = call["elapsed_ms"]
                    duration = f"{ms}ms" if ms is not None else "시간 미확인"
                    print(f"  {', '.join(call['tools']) or '텍스트'} · {duration}"
                          f" · 추론 {call['reasoning_tokens']}토큰")

    def display(self, answer):
        print(f"\n에이전트 › {answer.reply}")
        self.choices.clear()
        if answer.active_conditions:
            print("적용:", " · ".join(answer.active_conditions))

        labels = {"recommended": "추천", "needs_check": "확인 필요", "excluded": "제외"}
        shown = set()
        for row in answer.table:
            print(f"\n{row.label} · {row.quantity}개")
            for card in row.cards:
                shown.add(card.product_id)
                prefix = labels[card.bucket]
                if card.bucket == "recommended":
                    key = f"#{len(self.choices) + 1}"
                    self.choices[key] = TableSelection(key=row.key, product_id=card.product_id)
                    prefix = f"{key} 선택됨" if row.selected_id == card.product_id else key
                print(f"  {prefix}  {card.name}  {card.price:,}원")
        if answer.result:
            for bucket, label in labels.items():
                for card in getattr(answer.result, bucket):
                    if card.product_id not in shown:
                        print(f"  {label}  {card.name}  {card.price:,}원")
        if self.choices:
            print("  직접 선택: #번호")
        print()


async def start_stock(playground):
    with Session(engine) as db:
        sources = db.execute(
            select(Product.id, ProductOption.id, Product.name, ProductOption.name)
            .join(ProductOption, ProductOption.product_id == Product.id)
            .where(Product.is_active, ProductOption.is_active, ProductOption.stock == 0)
            .order_by((Product.category == "food").desc(), (Product.category == "snack").desc(),
                      Product.name, ProductOption.id).limit(10)
        ).all()

    # 실제 판정은 그대로 두고, 직접 선택까지 연습할 수 있는 품절 건을 우선한다.
    fallback = None
    for source in sources:
        product, option, _, _ = source
        cards = await asyncio.to_thread(
            agent._read_stock_cards, playground.user_id, playground.pet_id,
            StockSearch(product_id=product, option_id=option, quantity=1),
        )
        if any(card.product.bucket == "recommended" for card in cards):
            fallback = source
            break
        if cards and fallback is None:
            fallback = source

    if fallback is not None:
        product, option, name, variant = fallback
        playground.session_id = await agent.prepare_stock_chat(
            playground.user_id, playground.pet_id, product, option, 1,
        )
        if playground.session_id:
            playground.record({"stock": {"product": product, "option": option, "name": name}})
            print(f"품절 연습 · {name} ({variant}) 1개\n에이전트 › 대체 후보를 보실래요?")
            return
    print("확인한 품절 옵션에 대체 후보가 없어 일반 대화로 시작합니다.")


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stock", action="store_true", help="실제 품절 옵션으로 시작")
    args = parser.parse_args()
    if engine.url.host not in {"localhost", "127.0.0.1", "::1"}:
        raise SystemExit("로컬 개발 DB에서만 실행할 수 있습니다.")

    import_models()
    with Session(engine) as db:
        pets = db.execute(select(Pet.user_id, Pet.id, Pet.name).order_by(Pet.id)).all()
    if not pets:
        raise SystemExit("로컬 DB에 테스트용 반려견을 먼저 등록해 주세요.")
    index = 0
    if len(pets) > 1:
        for number, (_, pet_id, name) in enumerate(pets, 1):
            print(f"{number}. {name} ({str(pet_id)[:8]})")
        choice = input("테스트할 반려견 번호 › ").strip()
        if choice not in {str(i) for i in range(1, len(pets) + 1)}:
            raise SystemExit("목록에 없는 번호입니다.")
        index = int(choice) - 1

    user_id, pet_id, name = pets[index]
    directory = Path.home() / ".local/state/pet-playground"
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    model, label = resolve_model(PLAYGROUND_MODEL, provider="openai", api_mode="responses")
    playground = Playground(user_id, pet_id, directory / f"{uuid4()}.jsonl", model=model)
    print(f"모델 › {label} · reasoning {PLAYGROUND_SETTINGS['openai_reasoning_effort']}")
    print(f"{name} · 실제 모델 호출 비용 발생 · 종료 Ctrl+D · 새 대화 /reset")
    print(f"대화는 개발 DB에, 입력·모델 응답·상태는 로컬에 기록됩니다.\n{playground.path}")
    print("장바구니 변경과 프로필 저장은 실행하지 않습니다.\n")
    try:
        if args.stock:
            await start_stock(playground)
        while True:
            text = input("나 › ").strip()
            if text == "/quit":
                break
            if text == "/reset":
                playground.session_id = None
                playground.choices.clear()
                playground.record({"reset": True})
                print("새 대화를 시작합니다.")
            elif text.startswith("#") and text not in playground.choices:
                print("현재 목록에 표시된 #번호를 입력해 주세요.")
            elif text:
                await playground.send(text)
    except EOFError:
        print()
    finally:
        await close_shared_models()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print()
