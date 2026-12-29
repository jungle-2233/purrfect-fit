import Link from "next/link";
import { useMockSession } from "@/entities/session/useMockSession";
import { useCartStockNotice } from "../hooks/useCartStockNotice";

export function CartStockNotice() {
  const { session } = useMockSession();
  const owner = session?.userId ?? "guest";
  return <StockNotice key={owner} owner={owner} />;
}

function StockNotice({ owner }: { owner: string }) {
  const notice = useCartStockNotice(owner);
  if (!notice || (!notice.soldOut.length && !notice.shortages.length)) return null;
  return (
    <div className="space-y-2 rounded-2xl bg-surface px-4 py-3 text-sm text-foreground">
      <div role="status">
        {notice.soldOut.length > 0 && <p>장바구니에서 품절된 옵션이 있어요. {notice.soldOut.map(item => item.label).join(", ")}</p>}
        {notice.shortages.length > 0 && <p>담은 수량보다 재고가 적어요. {notice.shortages.join(", ")}</p>}
      </div>
      {notice.soldOut.map(original => (
        <div key={original.key}>
          <Link href={"/products/" + encodeURIComponent(original.line.productId) + "/alternatives"}
            className="text-brand underline underline-offset-4">
            {original.label} 대체 상품 비교
          </Link>
        </div>
      ))}
    </div>
  );
}
