import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Noto_Sans_KR } from "next/font/google";
import { SellerAccessGate } from "@/features/seller/components/SellerAccessGate";

const notoSansKr = Noto_Sans_KR({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "판매자센터 | 이렇개딱맞냥",
};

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
