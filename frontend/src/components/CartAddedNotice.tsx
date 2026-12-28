/** 장바구니에 담은 뒤 위쪽에 잠깐 뜨는 알림. CartDialog가 하나만 띄우므로 화면에서는 showAdded()를 부른다. */
export function CartAddedNotice({ onClose, onOpenCart }: { onClose: () => void; onOpenCart: () => void }) {
  return (
    <div role="status" className="fixed top-24 left-1/2 z-50 w-[min(360px,90vw)] -translate-x-1/2 rounded-xl border border-surface-border bg-white p-5 text-center shadow-xl">
      <button type="button" aria-label="담기 알림 닫기" onClick={onClose} className="absolute top-2 right-3 cursor-pointer text-xl">
        ×
      </button>
      <p className="mb-3 text-sm">상품이 장바구니에 담겼습니다</p>
      <button type="button" aria-haspopup="dialog" onClick={onOpenCart}
        className="cursor-pointer rounded-lg border border-safe px-5 py-2 text-sm font-bold text-safe">
        장바구니 바로가기 ›
      </button>
    </div>
  );
}
