import Link from "next/link";

export function HomeFooter() {
  return (
    <footer className="border-t border-surface-border bg-[#fafafa] text-foreground-muted">
      <div className="mx-auto grid max-w-[1280px] gap-8 px-5 pb-24 pt-12 text-[13px] md:grid-cols-[1.4fr_1fr_1fr] lg:px-8">
        <div>
          <p className="text-[19px] font-black tracking-[-0.025em] text-brand">이렇개딱맞냥</p>
          <p className="mt-2 leading-[1.6]">
            우리 아이에게 맞는 이유까지 알려주는 펫 쇼핑몰.
            <br />
            치수·원료·후기를 기준으로 안심하고 고르세요.
          </p>
          <p className="mt-4 text-[12px] text-[#8b7e76]">
            ※ 시연용 예시 카탈로그 화면입니다. 실제 결제·배송 기능은 연결되어 있지 않습니다.
          </p>
        </div>

        <div className="space-y-2">
          <p className="font-bold text-[#2d2420]">쇼핑 안내</p>
          <p>
            <Link href="/shop#best" className="hover:text-foreground">베스트 상품</Link>
          </p>
          <p>
            <Link href="/shop#exhibitions" className="hover:text-foreground">기획전</Link>
          </p>
          <p>
            <Link href="/shop#food-snack" className="hover:text-foreground">사료·간식</Link>
          </p>
        </div>

        <div className="space-y-2">
          <p className="font-bold text-[#2d2420]">고객센터</p>
          <p>이용안내 · 자주 묻는 질문</p>
          <p>교환 · 반품 안내</p>
          <p>이용약관 · 개인정보처리방침</p>
          <p>
            <Link href="/seller" className="hover:text-foreground">
              판매자센터
            </Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
