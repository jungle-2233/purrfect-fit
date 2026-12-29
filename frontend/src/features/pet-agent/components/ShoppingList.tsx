"use client";

import { useMemo, useState } from "react";
import { AnimatedDogViewer } from "@/components/dog-3d/AnimatedDogViewer";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { won } from "@/entities/cart/cart";
import { useShoppingList } from "../hooks/useShoppingList";

const shortCoat = {
  version: 2 as const, ears: { shape: null, length: null },
  colors: { base: null, back: null, belly: null, chest: null, legs: null,
    head: null, muzzle: null, tail: null, ears: null, white: null },
  ratios: { legs: null, tail: null, head: null, muzzle: null }, curl: null, furLength: 0.42,
};
const labels: Record<string, string> = {
  fit: "맞음", ambiguous: "애매", unfit: "안 맞음", safe: "등록 알레르기 원료 없음",
  unknown: "확인 필요", has: "알레르기 원료 · 제외", sold_out: "품절",
};
const action = "rounded-xl bg-brand px-5 py-3 font-bold text-white hover:bg-brand-hover disabled:opacity-50";

export function ShoppingList() {
  const list = useShoppingList();
  const { profile, chest, groomed, quote, owned, before, busy, phase, items, budget } = list;
  const [text, setText] = useState("");
  const selected = quote?.vest;
  const outfit = useMemo<DogOutfit | null>(() => {
    if (!selected?.sizeLabel || !selected.neckCm || !selected.backCm) return null;
    const { productId, name, sizeLabel, neckCm, chestCm, backCm } = selected;
    const color = name.startsWith("초록") ? "#377653" : "#eee1c0";
    return { sizeLabel, baseUrl: "", item: {
      productId, name, color, templateType: "vest", lining: color, shape: {}, points: {},
      sizes: [{ sizeLabel, neckCm, chestCm, backCm }], status: "ready",
      textureUrl: "data:image/svg+xml," + encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${color}"/></svg>`),
    } };
  }, [selected]);
  const size = useMemo(() => ({
    neckCm: profile?.neckCm ?? null, backCm: profile?.backCm ?? null,
    chestCm: chest ?? profile?.chestCm ?? null, weightKg: profile?.weightKg ?? null,
  }), [profile, chest]);
  const pick = quote?.snack ?? list.snacks.find(s => s.verdict === "safe");

  return <main className="mx-auto grid max-w-6xl gap-6 px-5 py-7 md:grid-cols-2">
    <section className="rounded-3xl bg-personalized p-5">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-black">{profile?.name ?? "콩이"}와 여행 준비</h1>
        <button className="text-sm underline" onClick={() => { list.reset(); setText(""); }}>시연 초기화</button>
      </div>
      <div className="relative h-64 md:h-80">
        <AnimatedDogViewer label="강아지 미리보기" baseUrl="/dogs/curly-white/" size={size}
          look={groomed ? shortCoat : null} outfit={outfit} loadingMessage="콩이를 불러오는 중이에요"
          fallback={<p>3D 미리보기를 불러오지 못했어요.</p>} />
      </div>
      {profile && <p className="mb-3 text-center text-sm font-bold">
        {groomed ? "오늘 미용" : `미용 ${profile.groomingWeeks}주 전`} · 가슴 {profile.chestCm}
        {chest ? ` → ${chest}cm` : `cm (${profile.measuredMonths}개월 전)`} · 알레르기 {profile.allergies.join(", ")}
      </p>}
      <p role="status" className="min-h-24 whitespace-pre-line rounded-2xl bg-white p-4 leading-relaxed">{list.reply}</p>
      <form className="mt-3 flex gap-2" onSubmit={event => {
        event.preventDefault();
        void list.send(text);
        setText("");
      }}>
        <input aria-label="메시지" value={text} onChange={e => setText(e.target.value)}
          className="min-w-0 flex-1 rounded-xl bg-white px-4" placeholder="콩이에게 말해 주세요" />
        <button className={action} disabled={busy || !text.trim()}>보내기</button>
      </form>
    </section>
    <section className="space-y-5 rounded-3xl border border-surface-border bg-white p-6">
      <div className="flex justify-between font-bold">
        <h2>구매 목록 · {items.length}품목</h2>
        {budget > 0 && <span>예산 {won(budget)}</span>}
      </div>
      {phase === "request" && <p className="text-foreground-muted">시연 전용 · 조끼와 간식, 필요하면 패딩과 담요도 함께 요청해 보세요.</p>}
      <p>{items.join(" · ")}</p>
      {owned && before && <div className="rounded-xl bg-surface-muted p-4 text-sm">
        <p>기존 패딩 · {labels[before.verdict]} → {labels[owned.verdict]}</p>
        {owned.blanket && <p>담요 · 구매 기록 있음</p>}
        {phase === "owned" && <button disabled={busy} className={`${action} mt-3`} onClick={() => list.send("응")}>보유품 빼기</button>}
      </div>}
      {list.searching && <p role="status">조끼 찾는 중…</p>}
      {list.vests.map(v => <button key={v.optionId} disabled={busy || v.verdict !== "fit"}
        aria-pressed={selected?.optionId === v.optionId} onClick={() => list.choose(v)}
        className="flex w-full justify-between rounded-xl border border-surface-border p-4 text-left aria-pressed:border-brand aria-pressed:bg-brand-soft">
        <span>{v.name} {v.sizeLabel} · {labels[v.verdict]}<br />
          {selected?.optionId === v.optionId && <strong>보호자가 고름</strong>}</span>
        <b>{won(v.price)}</b>
      </button>)}
      {list.snacks.filter(s => s.verdict !== "safe").map(s =>
        <p className="text-sm text-foreground-muted" key={s.optionId}>{s.name} · {labels[s.verdict]}</p>)}
      {pick && <p className="flex justify-between"><span>{pick.name} · 담김</span><b>{won(pick.price)}</b></p>}
      {quote && <div className="space-y-3 border-t border-surface-border pt-5">
        {quote.replacement && <p>교체 제안 · {quote.replacement.name} {won(quote.replacement.price)}</p>}
        <p className="text-xl font-black">상품 합계 {won(quote.total)}
          {quote.replacement && <span className="text-safe"> → {won(quote.vest.price + quote.replacement.price)}</span>}
        </p>
        <p className="text-sm text-foreground-muted">배송비 별도 · 주문서에서 확인해 주세요.</p>
        <button className={`${action} w-full`} disabled={busy || (quote.total > budget && !quote.replacement)}
          onClick={() => list.send("네")}>{quote.replacement ? "간식 바꾸고 주문서 보기" : "주문서 보기"}</button>
      </div>}
    </section>
  </main>;
}
