"use client";

import Link from "next/link";
import { useCallback, useRef } from "react";
import type { PurchaseProduct } from "@/entities/product/api";
import type { ProductSizeVerdict } from "@/entities/product/sizeVerdict";
import { useMemberDog } from "../hooks/useMemberDog";
import { useSizeVerdict } from "@/entities/product/useSizeVerdict";
import { sizeVerdictText } from "@/entities/product/sizeVerdictText";
import type { MemberDog } from "../types";
import { MissingMeasureForm } from "./MissingMeasureForm";

const plain = { card: "border-surface-border bg-white", badge: "bg-foreground-muted", title: "text-brand" };
const styles: Record<ProductSizeVerdict["verdict"], typeof plain> = {
  fit: { card: "border-safe/20 bg-safe-soft", badge: "bg-safe", title: "text-safe" },
  ambiguous: { card: "border-warn/40 bg-warn-soft", badge: "bg-warn", title: "text-warn" },
  unfit: { card: "border-danger/40 bg-danger-soft", badge: "bg-danger", title: "text-danger" },
  unknown: plain,
};

export function useMeasureSaveFocus() {
  const pendingFocus = useRef(false);

  const onMeasureSaved = useCallback(() => {
    pendingFocus.current = true;
  }, []);

  // 재판정 중 입력 폼이 사라져도 새 결과 제목에 초점을 돌려준다.
  const verdictHeadingRef = useCallback((heading: HTMLHeadingElement | null) => {
    if (!heading || !pendingFocus.current) return;
    pendingFocus.current = false;
    heading.focus();
  }, []);

  return { onMeasureSaved, verdictHeadingRef };
}

function Verdict({ item, dog }: { item: PurchaseProduct; dog: MemberDog }) {
  const state = useSizeVerdict(dog, item.productId);
  const measureSaveFocus = useMeasureSaveFocus();

  if (state.status === "loading") return <p role="status" className="mt-4 text-sm">사이즈를 확인하는 중이에요.</p>;
  if (state.status === "failed") return <p role="alert" className="mt-4 text-sm text-danger">사이즈 판정을 불러오지 못했어요. 새로고침해 주세요.</p>;

  return <SizeVerdictContent item={item} dog={dog} verdict={state.verdict} {...measureSaveFocus} />;
}

export function SizeVerdictContent({ item, dog, verdict, onMeasureSaved, verdictHeadingRef, selectedSizeId, needsCheck }: {
  item: PurchaseProduct;
  dog: MemberDog;
  verdict: ProductSizeVerdict;
  onMeasureSaved: () => void;
  verdictHeadingRef: (heading: HTMLHeadingElement | null) => void;
  selectedSizeId?: string;
  needsCheck?: boolean;
}) {
  const { badge, title, lines, missing } = sizeVerdictText(verdict, item, dog, selectedSizeId, needsCheck);
  const style = styles[verdict.verdict];

  return (
    <section aria-labelledby="size-verdict" className={`mt-4 rounded-2xl border px-5 py-3.5 ${style.card}`}>
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 shrink-0 rounded-full px-2.5 py-1 text-xs font-bold text-white ${style.badge}`}>{badge}</span>
        <h2 id="size-verdict" ref={verdictHeadingRef} tabIndex={-1} className={`text-lg leading-7 font-bold outline-none ${style.title}`}>{title}</h2>
      </div>
      {lines.map((line) => <p key={line} className="mt-1.5 text-[13px] leading-[21px]">{line}</p>)}
      {missing.length > 0 && <MissingMeasureForm parts={missing} onSaved={onMeasureSaved} />}
      <Link href="/dog-profile" className="mt-1.5 inline-block text-xs font-bold text-brand">아이 치수 고치기 ›</Link>
    </section>
  );
}

/** 구매 버튼 위에 보여 주는 사이즈 판정 */
export function SizeVerdictCard({ item }: { item: PurchaseProduct }) {
  const { loggedIn, profile } = useMemberDog();
  if (profile.status === "loading") return <p role="status" className="mt-4 text-sm">우리 아이 정보를 확인하는 중이에요.</p>;
  if (profile.status === "failed") return <p role="alert" className="mt-4 text-sm text-danger">아이 프로필을 불러오지 못했어요. 새로고침해 주세요.</p>;
  if (profile.dog) return <Verdict item={item} dog={profile.dog} />;

  return (
    <section aria-labelledby="size-verdict" className={`mt-4 rounded-2xl border px-5 py-3.5 ${plain.card}`}>
      <h2 id="size-verdict" className="text-lg leading-7 font-bold text-brand">우리 아이에게 맞는지 보려면</h2>
      <p className="mt-1.5 mb-3 text-[13px]">{loggedIn ? "아이 프로필을 먼저 등록해 주세요." : "로그인하면 아이 치수와 옷 치수를 비교해 드려요."}</p>
      <Link href={loggedIn ? "/dog-profile" : `/login?next=/products/${item.productId}`} className="inline-block rounded-[10px] bg-brand px-4 py-2 text-sm font-bold text-white">
        {loggedIn ? "프로필 등록하기" : "로그인하기"}
      </Link>
    </section>
  );
}
