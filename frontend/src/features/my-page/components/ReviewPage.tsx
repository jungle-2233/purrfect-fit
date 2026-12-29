"use client";

import Link from "next/link";
import { useState } from "react";
import { flushSync } from "react-dom";
import { LoginCard } from "@/components/LoginCard";
import { ReviewPhotos } from "@/components/ReviewPhotos";
import { TrashIcon } from "@/components/icons";
import { useConfirm } from "@/components/useConfirm";
import { useToast } from "@/components/useToast";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { toDotDate } from "@/lib/date";
import { useMyReviews } from "../hooks/useMyReviews";
import { findProduct } from "../productInfo";
import { photoChanges } from "../reviews";
import type { MyReview, Purchase } from "../types";
import { MyPageFrame } from "./MyPageFrame";
import { ProductLine } from "./ProductLine";
import { PurchaseRow, rowAction } from "./PurchaseRow";
import { ReviewDialog } from "./ReviewDialog";

function Empty({ children }: { children: string }) {
  return <p className="py-16 text-center text-sm text-(--sub)">{children}</p>;
}

type WritableProps = { items: Purchase[]; hasDog: boolean; onWrite: (purchase: Purchase) => void };

function WritableList({ items, hasDog, onWrite }: WritableProps) {
  if (!items.length) {
    return (
      <div className="py-16 text-center text-sm text-(--sub)">
        <p>지금 쓸 수 있는 후기가 없어요.</p>
        <p className="mt-1">상품을 받았다면 <Link href="/my-page/orders" className="font-bold text-(--brand) underline">주문 · 배송</Link>에서 구매확정해 주세요.</p>
      </div>
    );
  }
  return (
    <>
      {!hasDog && (
        <p className="mt-4 text-[13px] text-(--sub)">
          후기는 아이 정보와 함께 남겨요. <Link href="/dog-profile" className="font-bold text-(--brand) underline">아이 프로필</Link>을 먼저 등록해 주세요.
        </p>
      )}
      <ul className="divide-y divide-(--line)">
        {items.map((purchase) => (
          <PurchaseRow key={purchase.id} productId={purchase.productId} name={purchase.name} option={purchase.option} imageUrl={purchase.imageUrl} info={`${toDotDate(purchase.purchasedOn)} 구매`}>
            <button type="button" aria-haspopup="dialog" aria-label={`${purchase.name} 후기 쓰기`} disabled={!hasDog} onClick={() => onWrite(purchase)} className={rowAction}>
              후기 쓰기
            </button>
          </PurchaseRow>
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
        const { id, productId, name, option, writtenOn, answers, rating, text, imageUrl, imageUrls } = review;
        const productName = findProduct(productId)?.name ?? (name || "상품");
        return (
        <li key={id} className="grid gap-4 py-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ProductLine productId={productId} name={name} option={option} imageUrl={imageUrl} />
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
  const { status, reviews, writable, addReview, editReview, removeReview } = useMyReviews();
  const { confirm, dialog } = useConfirm();
  const [editing, setEditing] = useState<MyReview | null>(null);
  const dogState = useDogProfile();
  const dog = dogState.status === "ready" ? dogState.dog : null;
  const [tab, setTab] = useState<"writable" | "written">("writable");
  const [writing, setWriting] = useState<Purchase | null>(null);
  const { showToast, toast } = useToast();

  async function submit(orderItemId: string, petId: string, answers: Record<string, string>, rating: number, text: string, photos: string[]) {
    const failed = await addReview({ orderItemId, petId, answers, rating, content: text.trim() || null }, photos);
    // 창이 사라진 뒤에야 목록으로 포커스를 옮길 수 있다.
    flushSync(() => {
      setWriting(null);
      setTab("written");
      showToast("후기를 등록했어요", failed ? { tone: "partial", detail: `사진 ${failed}장은 올리지 못했어요` } : undefined);
    });
    document.getElementById("tab-written")?.focus();
  }

  async function saveEdit(review: MyReview, answers: Record<string, string>, rating: number, text: string, photos: string[]) {
    const { removed, added } = photoChanges(review, photos);
    const failed = await editReview(review.id, { answers, rating, content: text.trim() || null }, removed, added);
    flushSync(() => {
      setEditing(null);
      showToast("후기를 고쳤어요", failed ? { tone: "partial", detail: `사진 ${failed}장은 바꾸지 못했어요` } : undefined);
    });
    document.getElementById("tab-written")?.focus();
  }

  async function remove({ id }: MyReview) {
    if (!(await confirm("이 후기를 지울까요?", "지우기", {
      detail: "지우면 되돌릴 수 없어요.", cancelLabel: "그대로 두기", icon: <TrashIcon className="size-[22px]" />, isDanger: true,
    }))) return;
    try {
      await removeReview(id);
      showToast("후기를 지웠어요", { detail: "이 상품의 후기를 다시 쓸 수 있어요" });
    } catch {
      showToast("후기를 지우지 못했어요", { tone: "failed", detail: "잠시 뒤 다시 눌러 주세요" });
    }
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
                  onClick={() => setTab(key)}
                  className="-mb-px cursor-pointer border-b-[3px] border-transparent py-3 text-base font-bold text-(--sub) aria-pressed:border-(--brand) aria-pressed:text-(--brand)"
                >
                  {label} {count}
                </button>
              ))}
            </div>
            {tab === "writable" ? <WritableList items={writable} hasDog={dog !== null} onWrite={setWriting} /> : <WrittenList items={reviews} onEdit={setEditing} onDelete={remove} />}
          </>
        )}
      </section>
      {toast}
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
