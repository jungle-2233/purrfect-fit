import type { ReplacementConfirmation, ShoppingProduct, ShoppingRow, ShoppingTurnResponse } from "../types";
import { BagRow } from "./BagRow";
import { StockReplacementOptions } from "./CartReplacementOptions";

/** 품절된 상품 대신 살 수 있는 상품 목록 */
export function StockRows({ stock, answer, busy, onApprove, onReview, previewFor }: {
  stock?: ShoppingRow; answer: ShoppingTurnResponse; busy: boolean;
  onApprove: (offer: ReplacementConfirmation) => void; onReview: () => Promise<void>;
  previewFor: (item: ShoppingProduct) => React.ComponentProps<typeof BagRow>["preview"];
}) {
  const offer = answer.replacement;
  return (<>
    {answer.replacementUnavailable && <p role="status" className="text-sm text-warn">
      {stock?.cards.some(item => item.bucket === "recommended")
        ? "이전 교체안은 승인할 수 없어요. 최신 가격을 확인해 주세요."
        : "지금 교체할 수 있는 후보가 없어요."}
    </p>}
    {stock && <ul aria-label={stock.label} className="space-y-2.5">
      {stock.cards.map(item => (
        <BagRow key={item.productId} item={item} petId={answer.petId} stockVerdict={item.bucket} judged={stock}
          measurements={answer.measurements}
          notice={stock.notices?.[item.productId]} needsCheck={item.bucket === "needs_check"}
          preview={item.bucket === "excluded" ? undefined : previewFor(item)}>
          {!offer?.approved && item.bucket === "recommended" && (
            <StockReplacementOptions name={item.name} unitPrice={item.price} quantity={stock.quantity} busy={busy}
              offer={item.productId === offer?.productId ? offer : undefined} refresh={onReview} approve={onApprove} />
          )}
        </BagRow>
      ))}
    </ul>}
    </>
  );
}
