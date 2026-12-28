import { DelayedSkeleton } from "./DelayedSkeleton";
import { SkeletonBlock } from "./SellerSkeletons";

export function SellerOrdersSkeleton() {
  return (
    <DelayedSkeleton>
      <div role="status" aria-label="주문 목록을 불러오는 중이에요" className="grid gap-4">
        <div className="flex flex-wrap gap-2 rounded-2xl border border-(--line) bg-white p-4">
          {Array.from({ length: 5 }).map((_, index) => (
            <SkeletonBlock key={index} className="h-8 w-20 rounded-full" />
          ))}
        </div>
        <div className="grid gap-3 rounded-2xl border border-(--line) bg-white p-5">
          <SkeletonBlock className="h-5 w-32" />
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="flex items-center justify-between gap-3 py-2">
              <SkeletonBlock className="h-4 w-28" />
              <SkeletonBlock className="h-4 flex-1" />
              <SkeletonBlock className="h-4 w-20" />
              <SkeletonBlock className="h-8 w-24 rounded-lg" />
            </div>
          ))}
        </div>
      </div>
    </DelayedSkeleton>
  );
}
