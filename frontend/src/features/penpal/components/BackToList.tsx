import Link from "next/link";

/** 편지함으로 돌아가는 버튼 */
export function BackToList() {
  return (
    <Link href="/penpal" className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-white/60 pr-4 pl-2.5 text-[14px] font-bold text-brand transition hover:bg-white">
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="m15 6-6 6 6 6" />
      </svg>
      목록
    </Link>
  );
}
