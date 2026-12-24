import Link from "next/link";
import { PawIcon } from "@/components/icons";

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
            href="/#exhibitions"
            className="whitespace-nowrap underline decoration-[#b89b8d] underline-offset-2 hover:text-white"
          >
            겨울 산책 준비 기획전 보기
          </Link>
        </div>
      </div>

      <header className="border-b border-surface-border bg-white">
        <div className="mx-auto flex h-[68px] max-w-[1280px] items-center justify-between gap-4 px-4 sm:h-[76px] sm:px-6 lg:px-8">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap"
          >
            <span className="flex size-[32px] shrink-0 items-center justify-center rounded-[10px] bg-brand sm:size-[34px]">
              <PawIcon className="w-[20px] text-white sm:w-[22px]" />
            </span>
            <span className="text-[18px] font-black tracking-[-0.035em] text-brand sm:text-[22px]">
              이렇개딱맞냥
            </span>
          </Link>

          <nav
            aria-label="로그인 상단 메뉴"
            className="flex shrink-0 items-center gap-4 text-[13px] font-bold text-[#332a26] sm:gap-5"
          >
            <Link
              href="/products"
              className="hidden shrink-0 whitespace-nowrap hover:text-[#1f1917] md:inline"
            >
              전체 상품
            </Link>
            <Link
              href="/cart"
              className="hidden shrink-0 whitespace-nowrap hover:text-[#1f1917] md:inline"
            >
              장바구니
            </Link>
            <Link
              href={actionHref}
              className="shrink-0 whitespace-nowrap rounded-[6px] border border-surface-border px-3 py-1.5 text-xs font-bold text-[#332a26] transition hover:bg-[#fafafa]"
            >
              {actionLabel}
            </Link>
          </nav>
        </div>
      </header>
    </>
  );
}
