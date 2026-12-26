import { DelayedSkeleton } from "./DelayedSkeleton";
import { SkeletonBlock } from "./SellerSkeletons";

export const REVIEWS_PAGE_META = {
  title: "리뷰 관리",
  subtitle: "고객 후기와 실착 피드백을 확인하고 판매자 답글을 관리해요.",
} as const;

export function ReviewsSkeletonBody() {
  return (
    <DelayedSkeleton>
      <div role="status" aria-label="리뷰 목록을 불러오는 중이에요" className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="grid gap-2 rounded-2xl border border-(--line) bg-white p-4">
              <SkeletonBlock className="h-3.5 w-20" />
              <SkeletonBlock className="h-7 w-16" />
            </div>
          ))}
        </div>
        <div className="grid gap-3 rounded-2xl border border-(--line) bg-white p-5">
          <SkeletonBlock className="h-5 w-28" />
          <SkeletonBlock className="h-9 w-full rounded-xl" />
        </div>
        {Array.from({ length: 2 }).map((_, index) => (
          <div key={index} className="grid gap-3 rounded-2xl border border-(--line) bg-white p-5">
            <SkeletonBlock className="h-4 w-1/3" />
            <SkeletonBlock className="h-12 w-full rounded-xl" />
          </div>
        ))}
      </div>
    </DelayedSkeleton>
  );
}
