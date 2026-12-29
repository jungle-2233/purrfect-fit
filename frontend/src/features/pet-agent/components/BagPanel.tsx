import { useState } from "react";
import { useCartDialog } from "@/components/CartDialog";
import type { ShoppingProduct, ShoppingTurnResponse } from "../types";
import { exclusionReason, nextAction } from "../recommendationPanel";
import { firstPicks, pickable, previewOf } from "../bag";
import type { Turn } from "../talkStore";
import { BagRow } from "./BagRow";
import { BagTotal } from "./BagTotal";
import { useBagAdd } from "../hooks/useBagAdd";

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
  /** 지금 먹고 있는 상품 */
  foodId?: string;
  /** 애니메이션을 줄인 사람에게는 먹는 동작이 안 보이므로 없다 */
  onFeed?: (productId: string) => void;
}

/** 대화 화면 오른쪽: 답변으로 받은 상품을 입히거나 먹여 보고, 골라서 한꺼번에 담는다. */
export function BagPanel({ petName, turn, answer, wornProductId, onTryOn, foodId, onFeed }: BagPanelProps) {
  const [picked, setPicked] = useState<{ answer: ShoppingTurnResponse; ids: string[] } | null>(null);
  const { showAdded } = useCartDialog();
  const bag = useBagAdd();

  // 새 답변이 오면 고른 것도 처음부터 다시 정한다.
  const ids = answer && picked?.answer === answer ? picked.ids : firstPicks(answer);
  const { recommended = [], needsCheck = [], excluded = [] } = answer?.result ?? {};
  const canAdd = pickable({ recommended, needsCheck });
  const chosen = canAdd.filter(({ productId }) => ids.includes(productId));
  const isEmpty = !recommended.length && !needsCheck.length;

  const previewFor = ({ category, productId }: ShoppingProduct) => {
    const kind = previewOf(category);
    if (kind === "wear") {
      const isOn = productId === wornProductId;
      return { isOn, label: isOn ? "벗기기" : "입혀보기", toggle: () => onTryOn(productId) };
    }
    if (kind === "eat" && onFeed) {
      const isOn = productId === foodId;
      return { isOn, label: isOn ? "그만 먹이기" : "먹여보기", toggle: () => onFeed(productId) };
    }
  };
  const toggle = (id: string) => {
    if (answer) setPicked({ answer, ids: ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id] });
  };
  const row = (item: ShoppingProduct) => ({
    item, petId: answer!.petId, preview: previewFor(item),
    pick: canAdd.includes(item) ? { isPicked: ids.includes(item.productId), toggle: () => toggle(item.productId) } : undefined,
  });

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
            {recommended.map((item) => <BagRow key={item.productId} {...row(item)} />)}
          </ul>
        )}
        {needsCheck.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-[14px] font-bold text-warn">확인이 필요한 상품</h3>
            <ul className="space-y-2.5">{needsCheck.map((item) => <BagRow key={item.productId} {...row(item)} needsCheck />)}</ul>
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
      {canAdd.length > 0 && (
        <div className="shrink-0 space-y-3.5 rounded-[26px] bg-white p-4">
          <BagTotal chosen={chosen} />
          <button
            type="button"
            disabled={!bag.ready || chosen.length === 0}
            aria-busy={bag.isAdding}
            onClick={async () => {
              const added = await bag.add(chosen);
              if (!added.length) return;
              // 담은 상품만 체크를 푼다. 그대로 두면 위 금액에 두 번 들어간다. 못 담은 상품은 남겨 다시 고르지 않게 한다.
              setPicked((now) => now && now.answer !== answer ? now
                : { answer: answer!, ids: (now?.ids ?? ids).filter((id) => !added.some(({ productId }) => productId === id)) });
              showAdded(added);
            }}
            className="h-[52px] w-full rounded-full bg-brand text-[15px] font-bold text-white transition hover:bg-brand-hover disabled:opacity-60"
          >
            {chosen.length ? `${chosen.length}개 장바구니에 담기` : "담을 상품을 골라 주세요"}
          </button>
          {bag.problem && <p role="alert" className="px-1 text-[13px] text-danger">{bag.problem}</p>}
        </div>
      )}
    </div>
  );
}
