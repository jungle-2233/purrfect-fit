import { DelayedSkeleton } from "./DelayedSkeleton";

export const SELLER_PAGE_META = {
  dashboard: {
    title: "홈 대시보드",
    subtitle: "오늘의 할 일과 등록 상품 현황을 한눈에 관리해요.",
  },
} as const;

export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton-shimmer rounded-md ${className}`} />;
}

export function DashboardSkeletonBody() {
  return (
    <DelayedSkeleton>
      <div role="status" aria-label="판매자센터 대시보드를 불러오는 중이에요" className="grid gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="grid gap-2 rounded-2xl border border-(--line) bg-white p-4">
              <SkeletonBlock className="h-3.5 w-16" />
              <SkeletonBlock className="h-7 w-14" />
            </div>
          ))}
        </div>
        <div className="grid gap-3 rounded-2xl border border-(--line) bg-white p-5">
          <SkeletonBlock className="h-5 w-36" />
          <SkeletonBlock className="h-12 w-full rounded-xl" />
          <SkeletonBlock className="h-12 w-full rounded-xl" />
        </div>
        <div className="grid gap-3 rounded-2xl border border-(--line) bg-white p-5">
          <SkeletonBlock className="h-5 w-32" />
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3">
              <SkeletonBlock className="size-11 shrink-0 rounded-xl" />
              <div className="grid flex-1 gap-1.5">
                <SkeletonBlock className="h-3.5 w-2/5" />
                <SkeletonBlock className="h-3 w-1/4" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </DelayedSkeleton>
  );
}

export function AccessGateSkeletonCard() {
  return (
    <DelayedSkeleton>
      <div
        role="status"
        aria-label="판매자 권한을 확인하는 중이에요"
        className="grid w-full max-w-md justify-items-center gap-3 rounded-2xl border border-(--line) bg-white p-8"
      >
        <SkeletonBlock className="h-6 w-48" />
        <SkeletonBlock className="h-4 w-64" />
        <SkeletonBlock className="mt-2 h-10 w-36 rounded-xl" />
      </div>
    </DelayedSkeleton>
  );
}
