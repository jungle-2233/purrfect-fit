"use client";

import Link from "next/link";
import { useState } from "react";
import { flushSync } from "react-dom";
import { LoginCard } from "@/components/LoginCard";
import { ReviewPhotos } from "@/components/ReviewPhotos";
import { useConfirm } from "@/components/useConfirm";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { toDotDate } from "@/lib/date";
import { useMyReviews } from "../hooks/useMyReviews";
import { findProduct } from "../productInfo";
import { isDelivered, photoChanges } from "../reviews";
import type { MyReview, Purchase } from "../types";
import { MyPageFrame } from "./MyPageFrame";
import { ProductLine } from "./ProductLine";
import { ReviewDialog } from "./ReviewDialog";

function Empty({ children }: { children: string }) {
  return <p className="py-16 text-center text-sm text-(--sub)">{children}</p>;
}

type WritableProps = { items: Purchase[]; hasDog: boolean; onWrite: (purchase: Purchase) => void; onReceive: (purchase: Purchase) => void };
const action = "h-12 cursor-pointer rounded-[10px] border border-(--line) px-7 text-sm font-bold hover:border-(--brand) disabled:cursor-not-allowed disabled:opacity-40";

function WritableList({ items, hasDog, onWrite, onReceive }: WritableProps) {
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
            {isDelivered(purchase) ? (
              <button type="button" aria-haspopup="dialog" disabled={!hasDog} onClick={() => onWrite(purchase)} className={action}>
                후기 쓰기
              </button>
            ) : purchase.status === "shipping" ? (
              // 판매자가 보낸 상품만 받았다고 할 수 있다. 서버도 같은 검사를 한다.
              <button type="button" aria-haspopup="dialog" aria-label={`${purchase.name} 구매확정`} onClick={() => onReceive(purchase)} className={action}>
                구매확정
              </button>
            ) : (
              <p className="text-[13px] text-(--sub)">배송이 끝나면 쓸 수 있어요</p>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

type WrittenProps = { items: MyReview[]; onEdit: (review: MyReview) => void; onDelete: (review: MyReview) => void };
const small = "h-9 cursor-pointer rounded-[10px] border border-(--line) px-4 text-[13px] font-bold hover:border-(--brand)";

function WrittenList({ items, onEdit, onDelete }: WrittenProps) {
  if (!items.length) return <Empty>아직 쓴 후기가 없어요.</Empty>;
  return (
    <ul className="divide-y divide-(--line)">
      {items.map((review) => {
        const { id, productId, name, option, writtenOn, answers, rating, text, imageUrls } = review;
        const productName = findProduct(productId)?.name ?? (name || "상품");
        return (
        <li key={id} className="grid gap-4 py-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ProductLine productId={productId} name={name} option={option} />
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-1 text-sm text-(--sub)">{toDotDate(writtenOn)} 작성</p>
              <button type="button" aria-haspopup="dialog" aria-label={`${productName} 후기 고치기`} onClick={() => onEdit(review)} className={small}>고치기</button>
              <button type="button" aria-haspopup="dialog" aria-label={`${productName} 후기 지우기`} onClick={() => onDelete(review)} className={small}>지우기</button>
            </div>
          </div>
          {rating !== null && (
            <p role="img" aria-label={`별점 5점 중 ${rating}점`} className="text-base tracking-tight text-amber-600">{"★".repeat(rating)}{"☆".repeat(5 - rating)}</p>
          )}
          <ul className="flex flex-wrap gap-2">
            {answers.map((answer) => (
              <li key={answer} className="rounded-full bg-(--chip) px-3 py-1.5 text-[13px] font-bold text-(--brand)">{answer}</li>
            ))}
          </ul>
          {text && <p className="text-sm leading-6 break-words whitespace-pre-line">{text}</p>}
          <ReviewPhotos urls={imageUrls} />
        </li>
        );
      })}
    </ul>
  );
}

export function ReviewPage() {
  const { status, reviews, writable, addReview, editReview, removeReview, receive: receiveItem } = useMyReviews();
  const { confirm, dialog } = useConfirm();
  const [editing, setEditing] = useState<MyReview | null>(null);
  const dogState = useDogProfile();
  const dog = dogState.status === "ready" ? dogState.dog : null;
  const [tab, setTab] = useState<"writable" | "written">("writable");
  const [writing, setWriting] = useState<Purchase | null>(null);
  const [message, setMessage] = useState("");

  async function submit(orderItemId: string, petId: string, answers: Record<string, string>, rating: number, text: string, photos: string[]) {
    const failed = await addReview({ orderItemId, petId, answers, rating, content: text.trim() || null }, photos);
    // 창이 사라진 뒤에야 목록으로 포커스를 옮길 수 있다.
    flushSync(() => {
      setWriting(null);
      setTab("written");
      setMessage(failed ? `후기를 등록했어요. 사진 ${failed}장은 올리지 못했어요.` : "후기를 등록했어요.");
    });
    document.getElementById("tab-written")?.focus();
  }

  async function saveEdit(review: MyReview, answers: Record<string, string>, rating: number, text: string, photos: string[]) {
    const { removed, added } = photoChanges(review, photos);
    const failed = await editReview(review.id, { answers, rating, content: text.trim() || null }, removed, added);
    flushSync(() => {
      setEditing(null);
      setMessage(failed ? `후기를 고쳤어요. 사진 ${failed}장은 바꾸지 못했어요.` : "후기를 고쳤어요.");
    });
    document.getElementById("tab-written")?.focus();
  }

  async function receive({ id }: Purchase) {
    if (!(await confirm("상품을 받으셨나요? 구매확정은 되돌릴 수 없어요.", "구매확정"))) return;
    try {
      await receiveItem(id);
      setMessage(dog ? "구매를 확정했어요. 이제 후기를 쓸 수 있어요." : "구매를 확정했어요. 아이 프로필을 등록하면 후기를 쓸 수 있어요.");
    } catch {
      setMessage("구매를 확정하지 못했어요. 다시 눌러 주세요.");
    }
    document.getElementById("tab-writable")?.focus();
  }

  async function remove({ id }: MyReview) {
    if (!(await confirm("이 후기를 지울까요? 지우면 되돌릴 수 없어요.", "지우기"))) return;
    try {
      await removeReview(id);
      setMessage("후기를 지웠어요. 이 상품의 후기를 다시 쓸 수 있어요.");
    } catch {
      setMessage("후기를 지우지 못했어요. 다시 눌러 주세요.");
    }
    document.getElementById("tab-written")?.focus();
  }

  const tabs = [
    { key: "writable", label: "쓸 수 있는 후기", count: writable.filter(isDelivered).length },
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
            {tab === "writable" ? <WritableList items={writable} hasDog={dog !== null} onWrite={setWriting} onReceive={receive} /> : <WrittenList items={reviews} onEdit={setEditing} onDelete={remove} />}
          </>
        )}
      </section>
      {dialog}
      {editing && (
        <ReviewDialog
          key={editing.id}
          purchase={editing}
          dog={dog}
          initial={{ answers: editing.answerCodes, rating: editing.rating, text: editing.text, imageUrls: editing.imageUrls }}
          onClose={() => setEditing(null)}
          onSubmit={(answers, rating, text, photos) => saveEdit(editing, answers, rating, text, photos)}
        />
      )}
      {writing && dog && (
        <ReviewDialog
          key={writing.id}
          purchase={writing}
          dog={dog}
          onClose={() => setWriting(null)}
          onSubmit={(answers, rating, text, photos) => submit(writing.id, dog.petId, answers, rating, text, photos)}
        />
      )}
    </MyPageFrame>
  );
}
