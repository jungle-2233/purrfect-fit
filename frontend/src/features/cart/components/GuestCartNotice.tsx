import { usePathname } from "next/navigation";
import { useCartDialog } from "@/components/CartDialog";

/** 로그인 전이고 담은 상품도 없을 때 큰 장바구니 대신 보여 주는 작은 알림창 */
export function GuestCartNotice() {
  const { close, navigateFromCart } = useCartDialog();
  const pathname = usePathname();

  function goToLogin() {
    // 로그인 화면에서는 돌아갈 주소(next)가 지워지지 않게 창만 닫는다.
    if (pathname === "/login") close();
    else navigateFromCart(`/login?next=${encodeURIComponent(pathname)}`);
  }

  return (
    <section data-compact className="px-6 py-7 text-center">
      <h1 className="text-lg font-bold">장바구니가 비어 있어요</h1>
      <p className="mt-2 text-sm text-foreground-muted">로그인하면 전에 담아 둔 상품을 볼 수 있어요.</p>
      <div className="mt-6 grid grid-cols-2 gap-2 text-sm font-bold">
        <button type="button" onClick={close} className="cursor-pointer min-h-11 rounded-full bg-white text-brand hover:bg-surface-muted">
          닫기
        </button>
        <button type="button" onClick={goToLogin} className="cursor-pointer min-h-11 rounded-full bg-brand text-white hover:bg-brand-hover">
          로그인하기
        </button>
      </div>
    </section>
  );
}
