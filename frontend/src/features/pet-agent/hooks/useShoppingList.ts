"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { won } from "@/entities/cart/cart";
import { apiRequest } from "@/lib/apiClient";
import {
  acceptSearch, consent, orderPath, readBudget, readChest,
  type Choice, type Owned, type Quote,
} from "../basket";

type Profile = {
  name: string; chestCm: number; neckCm: number; backCm: number; weightKg: number;
  groomingWeeks: number; measuredMonths: number; allergies: string[];
};
type Phase = "request" | "measure" | "owned" | "search" | "review";
const names = ["패딩", "담요", "조끼", "간식"];
const path = "/api/pet-agent/trip";
const start = "필요한 물건과 전체 예산을 알려 주세요.";

export function useShoppingList() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("request");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [budget, setBudget] = useState(0);
  const [chest, setChest] = useState<number | null>(null);
  const [groomed, setGroomed] = useState(false);
  const [items, setItems] = useState<string[]>([]);
  const [owned, setOwned] = useState<Owned | null>(null);
  const [before, setBefore] = useState<Owned | null>(null);
  const [vests, setVests] = useState<Choice[]>([]);
  const [snacks, setSnacks] = useState<Choice[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [reply, setReply] = useState(start);
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState(false);
  const generation = useRef(0);
  const locked = useRef<string | null>(null);
  const vestRequest = useRef<AbortController | null>(null);

  function reset() {
    generation.current++;
    vestRequest.current?.abort();
    locked.current = null;
    setPhase("request");
    setProfile(null);
    setChest(null);
    setGroomed(false);
    setBudget(0);
    setItems([]);
    setOwned(null);
    setBefore(null);
    setVests([]);
    setSnacks([]);
    setQuote(null);
    setBusy(false);
    setSearching(false);
    setReply(start);
  }

  function request<T>(action: string, fields = {}, signal?: AbortSignal) {
    return apiRequest<T>(path, {
      method: "POST", body: { action, budget, chestCm: chest ?? profile?.chestCm, ...fields }, signal,
    });
  }

  async function search(id: number, cm: number) {
    setPhase("search");
    setItems(["조끼", "간식"]);
    setSearching(true);
    setReply("조끼와 간식을 같이 찾고 있어요.");
    const controller = new AbortController();
    vestRequest.current = controller;
    const params = { chestCm: cm };
    const clothes = request<Choice[]>("vest", params, controller.signal);
    const food = request<Choice[]>("snack", params);
    void clothes.then(rows => {
      if (acceptSearch(id, generation.current, locked.current)) setVests(rows);
    }).catch(() => {
      if (acceptSearch(id, generation.current, locked.current)) setReply("옷 조회에 실패했어요. 다시 찾아 주세요.");
    }).finally(() => {
      if (generation.current === id) setSearching(false);
    });
    const rows = await food;
    if (generation.current !== id) return;
    setSnacks(rows);
    const pick = rows.find(row => row.verdict === "safe");
    if (!locked.current) setReply(pick
      ? `${owned?.rejectedSnack ? `지난 기록 · ${owned.rejectedSnack}\n` : ""}${pick.name}을 골랐어요. 등록 원료를 확인하고 단위 가격을 비교했어요. 조끼를 골라 주세요.`
      : "원료와 재고를 확인한 간식이 없어요. 구매를 보류할게요.");
  }

  async function choose(vest: Choice) {
    if (busy || vest.verdict !== "fit") return;
    const id = ++generation.current;
    locked.current = vest.optionId;
    vestRequest.current?.abort();
    setSearching(false);
    setBusy(true);
    setQuote(null);
    setPhase("search");
    try {
      const result = await request<Quote>("quote", { vestId: vest.optionId });
      if (generation.current !== id) return;
      setQuote(result);
      setPhase("review");
      const excess = result.total - budget;
      setReply(`${result.vest.sizeLabel}이 맞아요. ` + (excess <= 0
        ? "예산 안에 들어요. 주문서를 볼까요?"
        : `${won(excess)} 초과예요. ` + (result.replacement
          ? `조끼는 두고 ${result.replacement.name}으로 바꿀까요?`
          : "조끼를 유지하면 예산에 맞는 간식이 없어요.")));
    } catch (error) {
      if (generation.current === id) {
        locked.current = null;
        setReply(error instanceof Error ? error.message : "다시 골라 주세요.");
      }
    } finally {
      if (generation.current === id) setBusy(false);
    }
  }

  async function send(message: string) {
    const text = message.trim();
    if (busy || !text) return;
    const id = generation.current;
    setBusy(true);
    try {
      if (phase === "request") {
        const amount = readBudget(text);
        const list = names.filter(name => text.includes(name));
        if (!amount || !list.includes("조끼") || !list.includes("간식")) {
          return setReply("시연 목록에는 조끼와 간식이 필요해요. 패딩·담요는 선택이에요. 전체 예산도 알려 주세요.");
        }
        const pet = await apiRequest<Profile>(path, {
          method: "POST", body: { action: "profile", budget: amount, chestCm: 1 },
        });
        if (id !== generation.current) return;
        setBudget(amount);
        setProfile(pet);
        setItems(list);
        setPhase("measure");
        setReply(`지난 미용은 ${pet.groomingWeeks}주 전이고 가슴둘레 ${pet.chestCm}cm는 ${pet.measuredMonths}개월 전 기록이에요. 그사이 달라졌나요? 지금 가슴둘레를 알려 주세요.`);
      } else if (phase === "measure" && profile) {
        const cm = readChest(text);
        if (!cm) return setReply("미용만으로 치수를 추측할 수 없어요. 지금 가슴둘레 한 개를 cm로 알려 주세요.");
        const [old, next] = await Promise.all([
          request<Owned>("owned"), request<Owned>("owned", { chestCm: cm }),
        ]);
        if (id !== generation.current) return;
        setGroomed(/오늘.*(짧게|밀었|미용했)/.test(text) && !/안 |않/.test(text));
        setChest(cm);
        setBefore(old);
        setOwned(next);
        const remove = [];
        if (items.includes("패딩") && next.verdict === "fit") remove.push(`기존 패딩은 가슴 여유가 ${old.slackCm}cm에서 ${next.slackCm}cm로 바뀌어 맞아요.`);
        if (items.includes("담요") && next.blanket) remove.push("담요는 구매한 기록이 있어요.");
        if (items.includes("패딩") && next.verdict !== "fit") return setReply("기존 패딩이 맞는지 확인되지 않아요. 패딩을 유지하고 구매를 보류해요. 치수를 다시 알려 주세요.");
        if (items.includes("담요") && !next.blanket) return setReply("담요 구매 기록이 없어 목록을 유지할게요.");
        if (!remove.length) return await search(id, cm);
        setPhase("owned");
        setReply(`${remove.join(" ")} 이번 목록에서 뺄까요?`);
      } else if (phase === "owned" && chest) {
        if (!consent(text) || text.includes("주문")) return setReply("목록을 유지할게요. 제외에 동의하면 ‘빼기’를 눌러 주세요.");
        await search(id, chest);
      } else if ((phase === "search" || phase === "review") && /조끼|할래|고를/.test(text)) {
        const matches = vests.filter(v => text.includes(v.name.split(" ")[0]));
        if (matches.length === 1 && !/말고|싫|아니|안 |[?？]/.test(text)) {
          setBusy(false);
          return await choose(matches[0]);
        }
        setReply("원하는 조끼를 목록에서 직접 골라 주세요.");
      } else if (phase === "review" && quote) {
        if (!consent(text) || text.includes("빼")) return setReply("선택을 유지할게요. 변경이나 주문서 이동은 확인 후에만 진행해요.");
        const snack = quote.replacement ?? quote.snack;
        if (quote.vest.price + snack.price > budget) return setReply("예산 초과로 주문을 보류했어요.");
        const pair = await request<Choice[]>("confirm", {
          vestId: quote.vest.optionId, snackId: snack.optionId, vestPrice: quote.vest.price,
          expectedTotal: quote.vest.price + snack.price,
        });
        if (id === generation.current) router.push(orderPath(pair));
      } else setReply("원하는 조끼를 목록에서 골라 주세요.");
    } catch (error) {
      if (generation.current === id) setReply(error instanceof Error ? error.message : "다시 시도해 주세요.");
    } finally {
      if (generation.current === id) setBusy(false);
    }
  }

  return { phase, profile, budget, chest, groomed, items, owned, before, vests, snacks, quote,
    reply, busy, searching, reset, choose, send };
}
