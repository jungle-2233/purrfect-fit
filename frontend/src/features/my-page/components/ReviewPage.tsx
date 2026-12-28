"use client";

import Link from "next/link";
import { useState } from "react";
import { flushSync } from "react-dom";
import { LoginCard } from "@/components/LoginCard";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { toDotDate } from "@/lib/date";
import { useMyReviews } from "../hooks/useMyReviews";
import type { MyReview, Purchase } from "../types";
import { MyPageFrame } from "./MyPageFrame";
import { ProductLine } from "./ProductLine";
import { ReviewDialog } from "./ReviewDialog";

function Empty({ children }: { children: string }) {
  return <p className="py-16 text-center text-sm text-(--sub)">{children}</p>;
}

function WritableList({ items, hasDog, onWrite }: { items: Purchase[]; hasDog: boolean; onWrite: (purchase: Purchase) => void }) {
  if (!items.length) return <Empty>지금 쓸 수 있는 후기가 없어요.</Empty>;
  return (
    <>
      {!hasDog && (
        <p className="mt-4 text-[13px] text-(--sub)">
          후기는 아이 정보와 함께 남겨요. <Link href="/dog-profile" className="font-bold text-(--brand) underline">아이 프로필</Link>을 먼저 등록해 주세요.
        </p>
      )}
      <ul className="divide-y divide-(--line)">
        {items.map((purchase) => (
          <li key={purchase.id} className="grid items-center gap-4 py-6 sm:grid-cols-[1fr_auto_auto] sm:gap-8">
            <ProductLine productId={purchase.productId} name={purchase.name} option={purchase.option} />
            <p className="text-sm text-(--sub)">{toDotDate(purchase.purchasedOn)} 구매</p>
            <button type="button" aria-haspopup="dialog" disabled={!hasDog} onClick={() => onWrite(purchase)} className="h-12 cursor-pointer rounded-[10px] border border-(--line) px-7 text-sm font-bold hover:border-(--brand) disabled:cursor-not-allowed disabled:opacity-40">
              후기 쓰기
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function WrittenList({ items }: { items: MyReview[] }) {
  if (!items.length) return <Empty>아직 쓴 후기가 없어요.</Empty>;
  return (
    <ul className="divide-y divide-(--line)">
      {items.map(({ id, productId, name, option, writtenOn, answers, text }) => (
        <li key={id} className="grid gap-4 py-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ProductLine productId={productId} name={name} option={option} />
            <p className="text-sm text-(--sub)">{toDotDate(writtenOn)} 작성</p>
          </div>
          <ul className="flex flex-wrap gap-2">
            {answers.map((answer) => (
              <li key={answer} className="rounded-full bg-(--chip) px-3 py-1.5 text-[13px] font-bold text-(--brand)">{answer}</li>
            ))}
          </ul>
          {text && <p className="text-sm leading-6 break-words whitespace-pre-line">{text}</p>}
        </li>
      ))}
    </ul>
  );
}

export function ReviewPage() {
  const { status, reviews, writable, addReview } = useMyReviews();
  const dogState = useDogProfile();
  const dog = dogState.status === "ready" ? dogState.dog : null;
  const [tab, setTab] = useState<"writable" | "written">("writable");
  const [writing, setWriting] = useState<Purchase | null>(null);
  const [message, setMessage] = useState("");

  async function submit(orderItemId: string, petId: string, answers: Record<string, string>, rating: number, text: string) {
    await addReview({ orderItemId, petId, answers, rating, content: text.trim() || null });
    // 창이 사라진 뒤에야 목록으로 포커스를 옮길 수 있다.
    flushSync(() => {
      setWriting(null);
      setTab("written");
      setMessage("후기를 등록했어요.");
    });
    document.getElementById("tab-written")?.focus();
  }

  const tabs = [
    { key: "writable", label: "쓸 수 있는 후기", count: writable.length },
    { key: "written", label: "쓴 후기", count: reviews.length },
  ] as const;

  return (
    <MyPageFrame title="후기 모음">
      {status === "login" && <LoginCard next="/my-page/reviews">로그인하면 쓴 후기와 쓸 수 있는 후기를 볼 수 있어요.</LoginCard>}
      <section aria-label="후기 모음" className="rounded-2xl border border-(--line) bg-white px-5 py-4 sm:px-7">
        {status === "loading" && <p role="status" className="py-16 text-center text-sm">후기를 불러오는 중이에요.</p>}
        {status === "failed" && <p role="alert" className="py-16 text-center text-sm">후기를 불러오지 못했어요. 새로고침해 주세요.</p>}
        {status === "ready" && (
          <>
            <div className="flex gap-6 border-b border-(--line)">
              {tabs.map(({ key, label, count }) => (
                <button
                  key={key}
                  id={`tab-${key}`}
                  type="button"
                  aria-pressed={tab === key}
                  onClick={() => {
                    setTab(key);
                    setMessage("");
                  }}
                  className="-mb-px cursor-pointer border-b-[3px] border-transparent py-3 text-base font-bold text-(--sub) aria-pressed:border-(--brand) aria-pressed:text-(--brand)"
                >
                  {label} {count}
                </button>
              ))}
            </div>
            <p role="status" className={message ? "mt-4 rounded-[10px] bg-(--notice) px-4 py-3 text-sm font-bold text-(--brand)" : ""}>{message}</p>
            {tab === "writable" ? <WritableList items={writable} hasDog={dog !== null} onWrite={setWriting} /> : <WrittenList items={reviews} />}
          </>
        )}
      </section>
      {writing && dog && (
        <ReviewDialog
          key={writing.id}
          purchase={writing}
          dog={dog}
          onClose={() => setWriting(null)}
          onSubmit={(answers, rating, text) => submit(writing.id, dog.petId, answers, rating, text)}
        />
      )}
    </MyPageFrame>
  );
}
