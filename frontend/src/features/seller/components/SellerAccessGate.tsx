"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { fetchSellerAccess, type SellerAccessState } from "../api";
import { AccessGateSkeletonCard } from "./SellerSkeletons";

function AccessShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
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
      <main className="flex flex-1 items-center justify-center px-4 py-12">{children}</main>
    </div>
  );
}

export function SellerAccessGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [state, setState] = useState<SellerAccessState | "loading">("loading");
  const [retryKey, setRetryKey] = useState(0);
  const loginHref = `/login?next=${encodeURIComponent(pathname || "/seller")}`;

  useEffect(() => {
    let active = true;
    fetchSellerAccess().then((next) => {
      if (!active) return;
      setState(next);
    });
    return () => {
      active = false;
    };
  }, [retryKey]);

  if (state === "authorized") return <>{children}</>;

  if (state === "loading") {
    return (
      <AccessShell>
        <AccessGateSkeletonCard />
      </AccessShell>
    );
  }

  if (state === "unauthenticated") {
    return (
      <AccessShell>
        <section className="grid w-full max-w-md justify-items-center gap-4 rounded-2xl border border-(--line) bg-white p-8 text-center">
          <h1 className="text-xl font-extrabold text-foreground">
            판매자센터는 로그인 후 이용할 수 있어요
          </h1>
          <p className="text-sm leading-6 text-(--sub)">
            입점 승인된 판매자 계정으로 로그인하면 스토어 현황을 관리할 수 있어요.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Link
              href={loginHref}
              className="inline-flex h-10 items-center rounded-xl bg-(--brand) px-5 text-sm font-bold text-white transition hover:bg-brand-hover"
            >
              로그인하기
            </Link>
            <Link
              href="/"
              className="inline-flex h-10 items-center rounded-xl border border-(--line) bg-white px-5 text-sm font-bold text-(--brand) transition hover:bg-(--field)"
            >
              쇼핑몰로 가기
            </Link>
          </div>
        </section>
      </AccessShell>
    );
  }

  if (state === "forbidden") {
    return (
      <AccessShell>
        <section className="grid w-full max-w-md justify-items-center gap-4 rounded-2xl border border-(--line) bg-white p-8 text-center">
          <h1 className="text-xl font-extrabold text-foreground">
            아직 판매자 계정이 아니에요
          </h1>
          <p className="text-sm leading-6 text-(--sub)">
            현재 로그인된 계정은 일반 보호자 계정이에요. 입점 승인된 판매자 계정으로 다시 로그인해 주세요.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Link
              href="/"
              className="rounded-xl bg-(--brand) px-5 py-2.5 text-sm font-bold text-white transition hover:bg-brand-hover"
            >
              쇼핑몰로 가기
            </Link>
            <span className="rounded-xl border border-(--line) bg-(--field) px-5 py-2.5 text-sm font-bold text-(--sub)">
              입점 신청 (준비 중)
            </span>
          </div>
        </section>
      </AccessShell>
    );
  }

  return (
    <AccessShell>
      <section role="alert" className="grid w-full max-w-md justify-items-center gap-4 rounded-2xl border border-(--line) bg-white p-8 text-center">
        <h1 className="text-lg font-extrabold text-(--danger)">권한을 확인하지 못했어요</h1>
        <p className="text-sm text-(--sub)">
          서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
        <button
          type="button"
          onClick={() => {
            setState("loading");
            setRetryKey((prev) => prev + 1);
          }}
          className="cursor-pointer rounded-xl bg-(--brand) px-5 py-2.5 text-sm font-bold text-white transition hover:bg-brand-hover"
        >
          다시 시도
        </button>
      </section>
    </AccessShell>
  );
}
