"use client";

import Link from "next/link";
import {
  AUTH_PROVIDER_LABELS,
  type MockUserSession,
} from "@/entities/session/types";

interface ActiveSessionPanelProps {
  session: MockUserSession;
  onLogout: () => void;
}

export function ActiveSessionPanel({
  session,
  onLogout,
}: ActiveSessionPanelProps) {
  const isSeller = session.accountType === "seller";
  const providerLabel = AUTH_PROVIDER_LABELS[session.provider ?? "email"];

  return (
    <section className="w-full px-5 py-14 sm:py-20">
      <div className="mx-auto w-full max-w-[400px]">
        <div className="text-center">
          <h1 className="text-[28px] font-black tracking-[-0.03em] text-[#1f1917]">
            로그인됨
          </h1>
          <p className="mt-2 text-sm text-[#786b63]">
            {isSeller ? "판매자 계정으로 로그인했습니다." : "현재 계정으로 쇼핑을 계속할 수 있습니다."}
          </p>
        </div>

        <div className="mt-8 rounded-[6px] border border-surface-border bg-[#fafafa] p-4">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-[#1f1917]">
              {session.displayName}
            </span>
            <span className="rounded-[4px] border border-surface-border bg-white px-2 py-0.5 text-xs font-medium text-[#5c4e46]">
              {providerLabel}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#786b63]">{session.email}</p>
        </div>

        <div className="mt-6 space-y-2.5">
          <Link
            href={isSeller ? "/seller" : "/shop"}
            className="flex h-12 w-full items-center justify-center rounded-[6px] bg-brand text-sm font-bold text-white transition hover:bg-brand-hover"
          >
            {isSeller ? "판매자센터로 가기" : "쇼핑 계속하기"}
          </Link>
          <button
            type="button"
            onClick={onLogout}
            className="h-11 w-full cursor-pointer rounded-[6px] border border-surface-border bg-white text-sm font-bold text-[#332a26] transition hover:bg-[#fafafa]"
          >
            로그아웃
          </button>
        </div>
      </div>
    </section>
  );
}
