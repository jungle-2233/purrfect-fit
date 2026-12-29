import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { useCartDialog } from "@/components/CartDialog";
import { won } from "@/entities/cart/cart";
import { productImage } from "@/entities/product/api";
import type { ShoppingProduct, ShoppingTurnResponse } from "../types";
import { cardReasons, exclusionReason, nextAction } from "../recommendationPanel";
import { canPick, firstPicks } from "../bag";
import type { Turn } from "../talkStore";
import { ProductDialogButton } from "./ProductDialog";
import { useBagAdd } from "../hooks/useBagAdd";

interface RowProps {
  item: ShoppingProduct;
  petId: string;
  needsCheck?: boolean;
  isWorn: boolean;
  onTryOn: () => void;
  /** 없으면 고를 수 없는 옷이다 */
  pick?: { isPicked: boolean; toggle: () => void };
}

function Row({ item, petId, needsCheck = false, isWorn, onTryOn, pick }: RowProps) {
  const sizeId = item.size.recommendedSizeId;
  const notes = cardReasons(item, needsCheck);
  const query = {
    petId,
    ...(sizeId ? { sizeId } : {}),
    ...(needsCheck ? { check: "1", checkAction: notes.join(" ") } : {}),
  };

  return (
    <li className={`flex gap-3 rounded-[22px] p-2.5 transition ${pick?.isPicked ? "bg-white" : "bg-white/55"}`}>
      <AssetImage src={productImage(item)} alt="" loading="eager" className="size-[84px] shrink-0 rounded-[16px] object-cover" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <ProductDialogButton productId={item.productId} query={query} className="text-[14px] font-bold leading-[1.35] text-foreground hover:underline">
          {item.name}
        </ProductDialogButton>
        {notes.map((note) => (
          <p key={note} className={`text-[13px] leading-[1.4] ${needsCheck && note === notes[0] ? "text-warn" : "text-foreground-muted"}`}>{note}</p>
        ))}
        <div className="mt-auto flex items-center justify-between gap-2">
          <span className="text-[14px] font-bold tabular-nums">{won(item.price)}</span>
          {item.category !== "clothes" ? (
            <ProductDialogButton productId={item.productId} query={query} className="flex min-h-9 items-center rounded-full bg-surface-muted px-3.5 text-[13px] font-bold text-brand hover:bg-brand-soft">
              상세 보기
            </ProductDialogButton>
          ) : <button
            type="button"
            aria-pressed={isWorn}
            aria-label={`${item.name} ${isWorn ? "벗기기" : "입혀보기"}`}
            onClick={onTryOn}
            className={`min-h-9 shrink-0 rounded-full px-3.5 text-[13px] font-bold transition ${isWorn ? "bg-brand text-white hover:bg-brand-hover" : "bg-surface-muted text-brand hover:bg-brand-soft"}`}
          >
            {isWorn ? "벗기기" : "입혀보기"}
          </button>}
        </div>
      </div>
      {pick && (
        <label className="-m-2.5 ml-0 flex w-11 shrink-0 cursor-pointer items-center justify-center">
          <span className="sr-only">{item.name} 담을 옷으로 고르기</span>
          <input type="checkbox" checked={pick.isPicked} onChange={pick.toggle} className="size-5 cursor-pointer accent-brand" />
        </label>
      )}
    </li>
  );
}

function emptyText(turn: Turn): string {
  // 서버는 대화만 저장하고 추천 결과는 저장하지 않는다.
  if (turn.status === "restored") return "지난 대화만 불러왔어요. 상품을 다시 보려면 한 번 더 말해 주세요.";
  if (turn.status === "answered" && turn.answer.result) {
    return nextAction(turn.answer) ?? "조건에 맞는 상품이 없어요.";
  }
  return "찾은 상품이 여기에 모여요.";
}

interface BagPanelProps {
  petName: string | null;
  turn: Turn;
  answer: ShoppingTurnResponse | null;
  wornProductId: string | null;
  onTryOn: (productId: string) => void;
}

/** 대화 화면 오른쪽: 답변으로 받은 옷을 입혀 보고, 골라서 한꺼번에 담는다. */
export function BagPanel({ petName, turn, answer, wornProductId, onTryOn }: BagPanelProps) {
  const [picked, setPicked] = useState<{ answer: ShoppingTurnResponse; ids: string[] } | null>(null);
  const { open } = useCartDialog();
  const bag = useBagAdd();

  // 새 답변이 오면 고른 것도 처음부터 다시 정한다.
  const ids = answer && picked?.answer === answer ? picked.ids : firstPicks(answer);
  const { recommended = [], needsCheck = [], excluded = [] } = answer?.result ?? {};
  const chosen = recommended.filter(({ productId }) => ids.includes(productId));
  const isEmpty = !recommended.length && !needsCheck.length;

  const row = (item: ShoppingProduct) => ({
    item, petId: answer!.petId, isWorn: item.productId === wornProductId, onTryOn: () => onTryOn(item.productId),
  });
  const toggle = (id: string) => {
    if (answer) setPicked({ answer, ids: ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id] });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3" aria-busy={turn.status === "sending"}>
      <h2 className="shrink-0 text-[22px] font-bold leading-[1.3] tracking-[-0.03em] text-foreground">
        {petName ? `${petName}에게 고른 상품` : "고른 상품"}
      </h2>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 [scrollbar-width:thin]">
        {turn.status === "sending" && !answer ? (
          <div aria-hidden className="space-y-2.5">
            {[0, 1, 2].map((index) => <div key={index} className="skeleton-shimmer h-[104px] rounded-[22px]" />)}
          </div>
        ) : isEmpty ? (
          <p className="rounded-[22px] bg-white/55 p-5 text-[14px] leading-[1.6] text-foreground-muted">
            {emptyText(turn)}
          </p>
        ) : null}
        {recommended.length > 0 && (
          <ul aria-label="추천 상품" className="space-y-2.5">
            {recommended.map((item) => (
              <Row key={item.productId} {...row(item)}
                pick={canPick(item) ? { isPicked: ids.includes(item.productId), toggle: () => toggle(item.productId) } : undefined} />
            ))}
          </ul>
        )}
        {needsCheck.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-[14px] font-bold text-warn">확인이 필요한 상품</h3>
            <ul className="space-y-2.5">{needsCheck.map((item) => <Row key={item.productId} {...row(item)} needsCheck />)}</ul>
          </section>
        )}
        {excluded.length > 0 && (
          <details className="rounded-[22px] bg-white/55 p-4 text-[13px]">
            <summary className="cursor-pointer font-bold">추천하지 않은 상품 {excluded.length}개</summary>
            <ul className="mt-2 space-y-2">
              {excluded.map((item) => <li key={item.productId}>{item.name} · {exclusionReason(item)}</li>)}
            </ul>
          </details>
        )}
      </div>
      {recommended.some(canPick) && (
        <div className="shrink-0 space-y-2 rounded-[26px] bg-white p-4">
          <p className="flex items-baseline justify-between px-1 text-[14px] font-medium text-foreground-muted">
            상품 금액
            <strong className="text-[20px] tabular-nums text-foreground">{won(chosen.reduce((sum, { price }) => sum + price, 0))}</strong>
          </p>
          <button
            type="button"
            disabled={!bag.ready || chosen.length === 0}
            aria-busy={bag.isAdding}
            onClick={async () => {
              if (await bag.add(chosen)) open();
            }}
            className="h-[52px] w-full rounded-full bg-brand text-[15px] font-bold text-white transition hover:bg-brand-hover disabled:opacity-60"
          >
            {chosen.length ? `추천 사이즈로 ${chosen.length}개 담기` : "담을 옷을 골라 주세요"}
          </button>
          {bag.problem && <p role="alert" className="px-1 text-[13px] text-danger">{bag.problem}</p>}
        </div>
      )}
    </div>
  );
}
