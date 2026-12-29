import { useMockSession } from "@/entities/session/useMockSession";
import type { SoldOutCartOption } from "../cartStock";
import { useCartStockNotice } from "../hooks/useCartStockNotice";
import type { ReplacementSession } from "../recheckReplacement";
import { CartReplacementOptions, type ReplacementCandidate } from "./CartReplacementOptions";

type ReplacementProps = {
  fallback?: React.ReactNode;
  stockIntro?: React.ReactNode;
  onExplore?: (original: SoldOutCartOption) => void;
  candidatesByOption?: ReadonlyMap<string, readonly ReplacementCandidate[]>;
  replacementSession?: ReplacementSession;
  onConfirmReplacement?: (original: SoldOutCartOption, candidate: ReplacementCandidate) => void;
};

export function CartStockNotice(props: ReplacementProps) {
  const { session } = useMockSession();
  return <StockNotice key={session?.userId ?? "guest"} owner={session?.userId ?? "guest"} {...props} />;
}

function StockNotice({ owner, candidatesByOption, replacementSession, onConfirmReplacement, onExplore, fallback, stockIntro }: ReplacementProps & { owner: string }) {
  const notice = useCartStockNotice(owner);
  if (!notice || (!notice.soldOut.length && !notice.shortages.length)) return fallback ?? null;
  return <>
    {stockIntro}
    <div className="space-y-2 rounded-2xl bg-white/60 px-4 py-3 text-sm text-foreground">
      <div role="status">
        {notice.soldOut.length > 0 && <p>장바구니에서 품절된 옵션이 있어요. {notice.soldOut.map(item => item.label).join(", ")}</p>}
        {notice.shortages.length > 0 && <p>담은 수량보다 재고가 적어요. {notice.shortages.join(", ")}</p>}
      </div>
      {notice.soldOut.map(original => (
        <div key={original.key}>
          {onExplore && <button type="button" className="block py-2 font-bold text-brand underline"
            onClick={() => onExplore(original)}>{original.label} 대체품 상담하기</button>}
          <CartReplacementOptions original={original} candidates={candidatesByOption?.get(original.key)}
            session={replacementSession} onConfirm={onConfirmReplacement} />
        </div>
      ))}
    </div>
  </>;
}
