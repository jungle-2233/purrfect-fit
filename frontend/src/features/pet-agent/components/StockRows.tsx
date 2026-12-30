import type { ShoppingProduct, ShoppingRow, ShoppingTurnResponse } from "../types";
import { BagRow } from "./BagRow";
import { CartReplacementOptions } from "./CartReplacementOptions";

function StockOffer({ answer, candidate, onApprove }: {
  answer: ShoppingTurnResponse; candidate: ShoppingRow["cards"][number]; onApprove: () => void;
}) {
  const offer = answer.replacement;
  if (!offer || offer.approved || candidate.productId !== offer.productId || candidate.bucket !== "recommended") return null;
  return (
    <CartReplacementOptions key={offer.optionId + offer.unitPrice} inline
      original={{ key: offer.sourceOptionId, label: "품절 상품", line: {
        productId: offer.sourceProductId, optionId: offer.sourceOptionId, option: "", quantity: offer.quantity,
      } }}
      candidates={[{ productId: candidate.productId, optionId: offer.optionId, label: candidate.name,
        unitPrice: offer.unitPrice, verdict: candidate.bucket, reason: answer.reply }]}
      session={answer} onConfirm={onApprove} />
  );
}

/** 품절된 상품 대신 살 수 있는 상품 목록 */
export function StockRows({ stock, answer, onApprove, previewFor }: {
  stock: ShoppingRow; answer: ShoppingTurnResponse; onApprove?: () => void;
  previewFor: (item: ShoppingProduct) => React.ComponentProps<typeof BagRow>["preview"];
}) {
  return (
    <ul aria-label={stock.label} className="space-y-2.5">
      {stock.cards.map(item => (
        <BagRow key={item.productId} item={item} petId={answer.petId} stockVerdict={item.bucket}
          notice={stock.notices?.[item.productId]} needsCheck={item.bucket === "needs_check"}
          preview={item.bucket === "excluded" ? undefined : previewFor(item)}>
          {onApprove && <StockOffer answer={answer} candidate={item} onApprove={onApprove} />}
        </BagRow>
      ))}
    </ul>
  );
}
