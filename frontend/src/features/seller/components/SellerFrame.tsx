import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";
import type { SellerDashboardBadges } from "../types";
import { SellerMenu } from "./SellerMenu";

interface SellerFrameProps {
  title: string;
  subtitle?: string;
  storeName?: string;
  badges?: Partial<SellerDashboardBadges>;
  activeHref?: string;
  actions?: ReactNode;
  hideDefaultAction?: boolean;
  children: ReactNode;
}

/** 상용 판매자센터(스마트스토어·윙) 구조의 전용 셸: 상단 유틸리티 바 + 고정 좌측 GNB + 넓은 메인 영역 */
export function SellerFrame({
  title,
  subtitle,
  badges,
  activeHref,
  actions,
  hideDefaultAction = false,
  children,
}: SellerFrameProps) {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-(--surface-border) bg-white px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <Logo />
          <span className="shrink-0 rounded-md bg-(--brand) px-2 py-0.5 text-[11px] font-bold text-white">
            판매자센터
          </span>
        </div>

        <Link
          href="/"
          className="shrink-0 rounded-lg border border-(--surface-border) bg-white px-3 py-1.5 text-xs font-bold text-(--foreground-muted) transition hover:border-(--brand) hover:text-(--brand)"
        >
          쇼핑몰로 가기 ↗
        </Link>
      </header>

      <div className="flex flex-1 flex-col lg:flex-row">
        <aside className="border-b border-brand bg-brand-hover text-surface lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] lg:w-[228px] lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-b-0">
          <SellerMenu badges={badges} activeHref={activeHref} />
        </aside>

        <main className="min-w-0 flex-1 px-4 py-6 lg:px-8">
          <div className="mx-auto grid w-full max-w-[1200px] gap-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="grid gap-1">
                <h1 className="text-[22px] leading-7 font-extrabold tracking-tight text-foreground">
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-xs text-(--foreground-muted)">{subtitle}</p>
                )}
              </div>

              {(actions || !hideDefaultAction) && (
                <div className="flex flex-wrap items-center gap-2">
                  {actions ?? (
                    <Link
                      href="/seller/products/new"
                      className="rounded-xl bg-(--brand) px-4 py-2 text-xs font-bold text-white transition hover:bg-brand-hover"
                    >
                      + 상품 등록
                    </Link>
                  )}
                </div>
              )}
            </div>

            {children}
          </div>
        </main>
      </div>
    </div>
  );
}