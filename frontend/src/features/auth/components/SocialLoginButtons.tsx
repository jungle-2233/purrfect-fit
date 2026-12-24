"use client";

import type { SocialAuthProvider } from "@/entities/session/types";

interface SocialLoginButtonsProps {
  onSelect: (provider: SocialAuthProvider) => void;
}

export function SocialLoginButtons({ onSelect }: SocialLoginButtonsProps) {
  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={() => onSelect("kakao")}
        className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[6px] bg-[#FEE500] text-sm font-bold text-[#191919] transition hover:brightness-95"
      >
        <svg viewBox="0 0 20 20" className="size-4 shrink-0 fill-[#191919]" aria-hidden="true">
          <path d="M10 2.5C5.3 2.5 1.5 5.45 1.5 9.1c0 2.34 1.57 4.4 3.93 5.56l-.8 2.94c-.07.26.22.46.44.31l3.52-2.34c.46.06.93.1 1.41.1 4.7 0 8.5-2.96 8.5-6.57 0-3.65-3.8-6.6-8.5-6.6z" />
        </svg>
        <span>카카오로 시작하기</span>
      </button>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => onSelect("naver")}
          className="flex h-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[6px] bg-[#03C75A] text-sm font-bold text-white transition hover:brightness-95"
        >
          <svg viewBox="0 0 20 20" className="size-3.5 shrink-0 fill-white" aria-hidden="true">
            <path d="M12.97 10.62L6.76 2H2v16h5.03V9.38L13.24 18H18V2h-5.03v8.62z" />
          </svg>
          <span>네이버</span>
        </button>

        <button
          type="button"
          onClick={() => onSelect("google")}
          className="flex h-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[6px] border border-surface-border bg-white text-sm font-bold text-[#1f1917] transition hover:bg-[#fafafa]"
        >
          <svg viewBox="0 0 20 20" className="size-4 shrink-0" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M19.2 10.2c0-.64-.06-1.26-.16-1.85H10v3.5h5.17a4.42 4.42 0 0 1-1.92 2.9v2.4h3.1c1.82-1.67 2.85-4.14 2.85-6.95z"
            />
            <path
              fill="#34A853"
              d="M10 19.6c2.59 0 4.76-.86 6.35-2.32l-3.1-2.4c-.86.58-1.96.92-3.25.92-2.5 0-4.62-1.69-5.38-3.96H1.42v2.48A9.6 9.6 0 0 0 10 19.6z"
            />
            <path
              fill="#FBBC05"
              d="M4.62 11.84a5.76 5.76 0 0 1 0-3.68V5.68H1.42a9.6 9.6 0 0 0 0 8.64l3.2-2.48z"
            />
            <path
              fill="#EA4335"
              d="M10 4.2c1.41 0 2.67.49 3.67 1.44l2.75-2.75C14.75 1.33 12.58.4 10 .4A9.6 9.6 0 0 0 1.42 5.68l3.2 2.48C5.38 5.89 7.5 4.2 10 4.2z"
            />
          </svg>
          <span>Google</span>
        </button>
      </div>
    </div>
  );
}
