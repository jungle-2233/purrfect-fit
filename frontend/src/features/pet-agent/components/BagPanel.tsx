import { useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { useCartDialog } from "@/components/CartDialog";
import { won } from "@/entities/cart/cart";
import { productImage } from "@/entities/product/api";
import type { ClothingRecommendation, ClothingTurnResponse } from "../types";
import { canPick, firstPicks } from "../bag";
import { ProductDialogButton } from "./ProductDialog";
import type { Turn } from "./TalkLog";
import { useBagAdd } from "../hooks/useBagAdd";

interface RowProps {
  item: ClothingRecommendation;
  petId: string;
  needsCheck?: boolean;
  isWorn: boolean;
  onTryOn: () => void;
  /** 없으면 고를 수 없는 옷이다 */
  pick?: { isPicked: boolean; toggle: () => void };
}

function Row({ item, petId, needsCheck = false, isWorn, onTryOn, pick }: RowProps) {
  const sizeId = item.size.recommendedSizeId;
  const query = {
    petId,
    ...(sizeId ? { sizeId } : {}),
    ...(needsCheck ? { check: "1", checkAction: item.needsCheckAction ?? "" } : {}),
  };
  const notes = [...new Set([item.needsCheckAction, ...item.reasons].filter(Boolean))].slice(0, 2);

  return (
    <li className={`flex gap-3 rounded-[22px] p-2.5 transition ${pick?.isPicked ? "bg-white" : "bg-white/55"}`}>
      <AssetImage src={productImage(item)} alt="" loading="eager" className="size-[84px] shrink-0 rounded-[16px] object-cover" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <ProductDialogButton productId={item.productId} query={query} className="text-[14px] font-bold leading-[1.35] text-foreground hover:underline">
          {item.name}
        </ProductDialogButton>
        {notes.map((note) => (
          <p key={note} className={`text-[13px] leading-[1.4] ${note === item.needsCheckAction ? "text-warn" : "text-foreground-muted"}`}>{note}</p>
        ))}
        {item.size.availability === "sold_out" && <p className="text-[13px] text-danger">추천 사이즈가 품절이에요</p>}
        <div className="mt-auto flex items-center justify-between gap-2">
          <span className="text-[14px] font-bold tabular-nums">{won(item.price)}</span>
          <button
            type="button"
            aria-pressed={isWorn}
            aria-label={`${item.name} ${isWorn ? "벗기기" : "입혀보기"}`}
            onClick={onTryOn}
            className={`min-h-9 shrink-0 rounded-full px-3.5 text-[13px] font-bold transition ${isWorn ? "bg-brand text-white hover:bg-brand-hover" : "bg-surface-muted text-brand hover:bg-brand-soft"}`}
          >
            {isWorn ? "벗기기" : "입혀보기"}
          </button>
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
  if (turn.status === "restored") return "지난 대화만 불러왔어요. 옷을 다시 보려면 한 번 더 말해 주세요.";
  if (turn.status !== "answered") return "찾은 옷이 여기에 모여요.";
  return turn.answer.nextAction
    ?? (turn.answer.result ? "조건에 맞는 옷이 없어요. 조건을 바꿔서 다시 말해 주세요." : "찾은 옷이 여기에 모여요.");
}

interface BagPanelProps {
  petName: string | null;
  turn: Turn;
  wornProductId: string | null;
  onTryOn: (productId: string) => void;
}

/** 대화 화면 오른쪽: 답변으로 받은 옷을 입혀 보고, 골라서 한꺼번에 담는다. */
export function BagPanel({ petName, turn, wornProductId, onTryOn }: BagPanelProps) {
  const answer = turn.status === "answered" ? turn.answer : null;
  const [picked, setPicked] = useState<{ answer: ClothingTurnResponse; ids: string[] } | null>(null);
  const { open } = useCartDialog();
  const bag = useBagAdd();

  // 새 답변이 오면 고른 것도 처음부터 다시 정한다.
  const ids = answer && picked?.answer === answer ? picked.ids : firstPicks(answer);
  const { recommended = [], needsCheck = [], excluded = [] } = answer?.result ?? {};
  const chosen = recommended.filter(({ productId }) => ids.includes(productId));
  const found = answer?.result ? [] : answer?.catalogMatches?.items ?? [];
  const isEmpty = !recommended.length && !needsCheck.length && !found.length;

  const row = (item: ClothingRecommendation) => ({
    item, petId: answer!.petId, isWorn: item.productId === wornProductId, onTryOn: () => onTryOn(item.productId),
  });
  const toggle = (id: string) => {
    if (answer) setPicked({ answer, ids: ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id] });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3" aria-busy={turn.status === "sending"}>
      <h2 className="shrink-0 text-[22px] font-bold leading-[1.3] tracking-[-0.03em] text-foreground">
        {petName ? `${petName}에게 고른 옷` : "고른 옷"}
      </h2>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 [scrollbar-width:thin]">
        {turn.status === "sending" ? (
          <div aria-hidden className="space-y-2.5">
            {[0, 1, 2].map((index) => <div key={index} className="skeleton-shimmer h-[104px] rounded-[22px]" />)}
          </div>
        ) : isEmpty ? (
          <p className="rounded-[22px] bg-white/55 p-5 text-[14px] leading-[1.6] text-foreground-muted">
            {emptyText(turn)}
          </p>
        ) : null}
        {recommended.length > 0 && (
          <ul aria-label="바로 살 수 있는 옷" className="space-y-2.5">
            {recommended.map((item) => (
              <Row key={item.productId} {...row(item)}
                pick={canPick(item) ? { isPicked: ids.includes(item.productId), toggle: () => toggle(item.productId) } : undefined} />
            ))}
          </ul>
        )}
        {needsCheck.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-[14px] font-bold text-warn">확인이 필요한 옷</h3>
            <ul className="space-y-2.5">{needsCheck.map((item) => <Row key={item.productId} {...row(item)} needsCheck />)}</ul>
          </section>
        )}
        {found.length > 0 && (
          <ul aria-label="찾은 상품" className="space-y-2.5">
            {found.map((item) => (
              <li key={item.productId}>
                <ProductDialogButton productId={item.productId} className="flex w-full items-center gap-3 rounded-[22px] bg-white/70 p-2.5 hover:bg-white">
                  <AssetImage src={productImage(item)} alt="" loading="eager" className="size-[72px] shrink-0 rounded-[16px] object-cover" />
                  <span className="min-w-0 space-y-1 text-[14px] font-bold leading-[1.35]">
                    <span className="block">{item.name}</span>
                    <span className="block tabular-nums">{won(item.price)}</span>
                  </span>
                </ProductDialogButton>
              </li>
            ))}
          </ul>
        )}
        {excluded.length > 0 && (
          <details className="rounded-[22px] bg-white/55 p-4 text-[13px]">
            <summary className="cursor-pointer font-bold">추천하지 않은 옷 {excluded.length}개</summary>
            <ul className="mt-2 space-y-2">
              {excluded.map((item) => <li key={item.productId}>{item.name} · {item.conflictReasons[0]}</li>)}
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
