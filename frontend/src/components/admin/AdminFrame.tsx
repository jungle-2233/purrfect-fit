import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { AdminNav } from "./AdminNav";

/** 관리자 화면의 틀. 판매자센터와 같은 모양의 머리글을 쓴다. */
export function AdminFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-surface-border bg-white px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <Logo isCompact />
          <span className="shrink-0 rounded-md bg-brand px-2 py-0.5 text-[11px] font-bold text-white">관리자</span>
        </div>
        <Link href="/" className="shrink-0 rounded-lg border border-surface-border bg-white px-3 py-1.5 text-xs font-bold text-foreground-muted transition hover:border-brand hover:text-brand">
          쇼핑몰로 가기 ↗
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col gap-5 px-4 py-6 lg:px-8"><AdminNav />{children}</main>
    </div>
  );
}
