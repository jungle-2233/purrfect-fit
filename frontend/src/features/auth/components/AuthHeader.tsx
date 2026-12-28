import Link from "next/link";
import { Logo } from "@/components/Logo";

interface AuthHeaderProps {
  actionLabel?: string;
  actionHref?: string;
}

export function AuthHeader({
  actionLabel = "홈으로",
  actionHref = "/",
}: AuthHeaderProps) {
  return (
    <>
      <div className="bg-[#2c1c16] text-[#f9f3ee]">
        <div className="mx-auto flex min-h-[34px] max-w-[1280px] flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-4 py-1.5 text-[12px] font-medium">
          <span className="whitespace-nowrap">이렇개딱맞냥 회원 전용</span>
          <span className="hidden text-[#9e8579] sm:inline" aria-hidden="true">
            |
          </span>
          <Link
            href="/shop#exhibitions"
            className="whitespace-nowrap underline decoration-[#b89b8d] underline-offset-2 hover:text-white"
          >
            겨울 산책 준비 기획전 보기
          </Link>
        </div>
      </div>

      <header className="border-b border-surface-border bg-white">
        <div className="mx-auto flex h-[68px] max-w-[1280px] items-center justify-between gap-4 px-4 sm:h-[76px] sm:px-6 lg:px-8">
          <Logo />

          <nav
            aria-label="로그인 상단 메뉴"
            className="flex shrink-0 items-center gap-4 text-[13px] font-bold text-[#332a26] sm:gap-5"
          >
            <Link
              href={actionHref}
              className="shrink-0 whitespace-nowrap text-[13px] font-bold text-foreground transition hover:opacity-80"
            >
              {actionLabel}
            </Link>
          </nav>
        </div>
      </header>
    </>
  );
}
