import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Noto_Sans_KR } from "next/font/google";
import { SellerAccessGate } from "@/features/seller/components/SellerAccessGate";

const notoSansKr = Noto_Sans_KR({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "판매자센터 | 이렇개딱맞냥",
};

// 공통 컴포넌트(Card 등)가 쓰는 별칭 변수만 globals.css 토큰에 연결한다.
// (--brand, --danger 등 같은 이름 변수를 자기 자신으로 재정의하면 CSS 순환 참조로 무효화됨)
const SELLER_THEME_TOKENS =
  "[--chip:var(--surface-muted)] [--field:var(--surface)] [--line:var(--surface-border)] [--notice:var(--surface-muted)] [--page:var(--background)] [--sub:var(--foreground-muted)]";

export default function SellerLayout({ children }: { children: ReactNode }) {
  return (
    <div
      className={`${notoSansKr.className} min-h-screen bg-background text-foreground ${SELLER_THEME_TOKENS}`}
    >
      <SellerAccessGate>{children}</SellerAccessGate>
    </div>
  );
}
