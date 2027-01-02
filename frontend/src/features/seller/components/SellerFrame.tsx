import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";
import type { SellerDashboardBadges } from "../types";
import { PlaceLoadNotice } from "./place/PlaceLoadNotice";
import { SellerMenu } from "./SellerMenu";

interface SellerFrameProps {
  title: string;
  subtitle?: string;
  storeName?: string;
  badges?: Partial<SellerDashboardBadges>;
  activeHref?: string;
  actions?: ReactNode;
  children: ReactNode;
}

export function SellerFrame({
  title,
  subtitle,
  storeName,
  badges,
  activeHref,
  actions,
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
          {storeName && (
            <span className="hidden truncate text-xs font-semibold text-(--foreground-muted) sm:inline">
              {storeName}
            </span>
          )}
        </div>

        <Link
          href="/"
          className="shrink-0 rounded-lg border border-(--surface-border) bg-white px-3 py-1.5 text-xs font-bold text-(--foreground-muted) transition hover:border-(--brand) hover:text-(--brand)"
        >
          메인으로 가기 ↗
        </Link>
      </header>

      <div className="flex flex-1 flex-col lg:flex-row">
        <aside className="border-b border-brand bg-brand-hover text-surface lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] lg:w-[228px] lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-b-0">
          <SellerMenu badges={badges} activeHref={activeHref} />
        </aside>

        <main className="min-w-0 flex-1 px-4 py-6 lg:px-8">
          <div className="mx-auto grid w-full max-w-[1200px] gap-5 *:min-w-0">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="grid gap-1">
                {/* 모든 화면이 홈 바로 아래라, 방문 기록 대신 늘 홈으로 돌아간다 */}
                {activeHref && activeHref !== "/seller" && (
                  <Link
                    href="/seller"
                    className="flex min-h-11 items-center gap-1 justify-self-start text-sm font-bold text-(--brand) hover:underline"
                  >
                    <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
                    홈으로
                  </Link>
                )}
                <h1 className="text-[22px] leading-7 font-extrabold tracking-tight text-foreground">
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-xs text-(--foreground-muted)">{subtitle}</p>
                )}
              </div>
              {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
            </div>

            <PlaceLoadNotice />
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
