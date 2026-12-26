export const SELLER_PAGE_META = {
  dashboard: {
    title: "홈 대시보드",
    subtitle: "오늘의 할 일, 판매·주문 현황, 성과 지표를 한눈에 관리해요.",
  },
  qna: {
    title: "상품 문의 (Q&A)",
    subtitle: "고객 문의를 확인하고 비슷한 질문은 묶어 한 번에 답변할 수 있어요.",
  },
  inspections: {
    title: "상품 정보 수정 제안",
    subtitle: "판매자 승인 전에는 기존 상품 정보가 자동으로 변경되지 않아요.",
  },
  reviews: {
    title: "리뷰 관리",
  },
  orders: {
    title: "주문 · 발송 관리",
    subtitle: "신규 주문 발주 확인, 송장번호 입력, 배송 상태를 목록에서 바로 처리해요.",
  },
  analytics: {
    title: "성과 대시보드",
    subtitle: "매출, 주문 추이, 카테고리 비중, 고객 응대 지표를 한눈에 확인해요.",
  },
  productNew: {
    title: "상품 등록",
    subtitle: "기본 정보, 이미지, 사이즈표, 고시정보를 입력해 상품을 등록해요.",
  },
  productEdit: {
    title: "상품 수정",
    subtitle: "기본 정보, 이미지, 사이즈표, 고시정보를 입력해 상품을 등록해요.",
  },
} as const;

export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton-shimmer rounded-md ${className}`} />;
}

function KpiCardSkeleton() {
  return (
    <div className="grid gap-2 rounded-2xl border border-(--line) bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-3.5 w-16" />
        <SkeletonBlock className="h-5 w-12 rounded-full" />
      </div>
      <SkeletonBlock className="h-7 w-24" />
      <SkeletonBlock className="h-3 w-32" />
    </div>
  );
}

function TableCardSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="grid gap-4 rounded-2xl border border-(--line) bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SkeletonBlock className="h-5 w-32" />
        <SkeletonBlock className="h-9 w-56 rounded-lg" />
      </div>
      <div className="grid gap-3">
        <SkeletonBlock className="h-9 w-full rounded-lg" />
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} className="flex items-center gap-3 border-b border-(--line) pb-3 last:border-b-0 last:pb-0">
            <SkeletonBlock className="size-11 shrink-0 rounded-xl" />
            <div className="grid flex-1 gap-1.5">
              <SkeletonBlock className="h-3.5 w-2/5" />
              <SkeletonBlock className="h-3 w-1/4" />
            </div>
            <SkeletonBlock className="h-6 w-16 rounded-full" />
            <SkeletonBlock className="h-8 w-20 rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardSkeletonBody() {
  return (
    <div role="status" aria-label="판매자센터 대시보드를 불러오는 중이에요" className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <KpiCardSkeleton key={index} />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, index) => (
          <div key={index} className="grid gap-3 rounded-2xl border border-(--line) bg-white p-5">
            <SkeletonBlock className="h-5 w-28" />
            <SkeletonBlock className="h-14 w-full rounded-xl" />
            <SkeletonBlock className="h-14 w-full rounded-xl" />
          </div>
        ))}
      </div>
      <TableCardSkeleton rows={4} />
    </div>
  );
}

export function QnaSkeletonBody() {
  return (
    <div role="status" aria-label="상품 Q&A 목록을 불러오는 중이에요" className="grid gap-4">
      <div className="grid gap-3 rounded-2xl border border-(--line) bg-white p-5">
        <SkeletonBlock className="h-5 w-28" />
        <div className="grid gap-3 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="grid gap-2 rounded-xl border border-(--line) bg-(--field) p-4">
              <div className="flex items-center justify-between gap-2">
                <SkeletonBlock className="h-3.5 w-14" />
                <SkeletonBlock className="h-5 w-12 rounded-full" />
              </div>
              <SkeletonBlock className="h-4 w-32" />
              <SkeletonBlock className="h-3 w-40" />
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-4 rounded-2xl border border-(--line) bg-white p-5">
        <SkeletonBlock className="h-5 w-44" />
        {Array.from({ length: 2 }).map((_, index) => (
          <div key={index} className="grid gap-3 rounded-xl border border-(--line) bg-(--field) p-4">
            <div className="flex flex-wrap items-center gap-2">
              <SkeletonBlock className="h-5 w-20 rounded-full" />
              <SkeletonBlock className="h-4 w-48" />
            </div>
            <SkeletonBlock className="h-4 w-3/4" />
            <SkeletonBlock className="h-10 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function InspectionsSkeletonBody() {
  return (
    <div role="status" aria-label="수정 제안 목록을 불러오는 중이에요" className="grid gap-4">
      <div className="grid gap-4 rounded-2xl border border-(--line) bg-white p-5">
        <SkeletonBlock className="h-11 w-full rounded-xl" />
        <div className="flex gap-6 border-b border-(--line) pb-3">
          <SkeletonBlock className="h-5 w-32" />
          <SkeletonBlock className="h-5 w-32" />
        </div>
        {Array.from({ length: 2 }).map((_, index) => (
          <div key={index} className="grid gap-3 rounded-xl border border-(--line) bg-(--field) p-4">
            <div className="flex items-center gap-2">
              <SkeletonBlock className="h-5 w-20 rounded-full" />
              <SkeletonBlock className="h-4 w-40" />
            </div>
            <SkeletonBlock className="h-16 w-full rounded-lg" />
            <div className="flex justify-end gap-2">
              <SkeletonBlock className="h-9 w-20 rounded-lg" />
              <SkeletonBlock className="h-9 w-24 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ReviewsSkeletonBody() {
  return (
    <div role="status" aria-label="리뷰 목록을 불러오는 중이에요" className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <KpiCardSkeleton key={index} />
        ))}
      </div>
      <div className="grid gap-4 rounded-2xl border border-(--line) bg-white p-5">
        <SkeletonBlock className="h-5 w-28" />
        {Array.from({ length: 2 }).map((_, index) => (
          <div key={index} className="grid gap-3 rounded-xl border border-(--line) bg-(--field) p-4">
            <div className="flex items-center gap-2">
              <SkeletonBlock className="h-5 w-16 rounded-full" />
              <SkeletonBlock className="h-4 w-36" />
            </div>
            <SkeletonBlock className="h-4 w-5/6" />
            <SkeletonBlock className="h-4 w-2/3" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function OrdersSkeletonBody() {
  return (
    <div role="status" aria-label="주문 목록을 불러오는 중이에요" className="grid gap-4">
      <div className="flex flex-wrap gap-2 rounded-2xl border border-(--line) bg-white p-4">
        {Array.from({ length: 5 }).map((_, index) => (
          <SkeletonBlock key={index} className="h-8 w-20 rounded-full" />
        ))}
      </div>
      <TableCardSkeleton rows={5} />
    </div>
  );
}

export function AnalyticsSkeletonBody() {
  return (
    <div role="status" aria-label="성과 대시보드를 불러오는 중이에요" className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <KpiCardSkeleton key={index} />
        ))}
      </div>
      <div className="grid gap-4 rounded-2xl border border-(--line) bg-white p-5">
        <SkeletonBlock className="h-5 w-36" />
        <div className="flex h-40 items-end gap-3 pt-4">
          {["h-14", "h-24", "h-16", "h-32", "h-20", "h-28", "h-18"].map((heightClass, index) => (
            <SkeletonBlock key={index} className={`flex-1 rounded-t-md ${heightClass}`} />
          ))}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-44 rounded-2xl border border-(--line) bg-white p-5">
          <SkeletonBlock className="h-5 w-40" />
          <div className="mt-4 grid gap-3">
            <SkeletonBlock className="h-3 w-full" />
            <SkeletonBlock className="h-3 w-4/5" />
            <SkeletonBlock className="h-3 w-3/5" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 rounded-2xl border border-(--line) bg-white p-5">
          {Array.from({ length: 4 }).map((_, index) => (
            <SkeletonBlock key={index} className="h-14 rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function ProductRegisterSkeletonBody() {
  return (
    <div role="status" aria-label="상품 정보를 불러오는 중이에요" className="grid gap-4">
      <div className="flex gap-2 overflow-hidden rounded-2xl border border-(--line) bg-white p-2.5">
        {Array.from({ length: 6 }).map((_, index) => (
          <SkeletonBlock key={index} className="h-8 w-24 shrink-0 rounded-lg" />
        ))}
      </div>
      <div className="grid gap-4 rounded-2xl border border-(--line) bg-white p-5">
        <SkeletonBlock className="h-5 w-32" />
        <div className="grid gap-3 md:grid-cols-2">
          <SkeletonBlock className="h-11 w-full rounded-xl" />
          <SkeletonBlock className="h-11 w-full rounded-xl" />
          <SkeletonBlock className="h-11 w-full rounded-xl" />
          <SkeletonBlock className="h-11 w-full rounded-xl" />
        </div>
      </div>
      <div className="grid gap-3 rounded-2xl border border-(--line) bg-white p-5">
        <SkeletonBlock className="h-5 w-36" />
        <SkeletonBlock className="h-36 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function AccessGateSkeletonCard() {
  return (
    <div
      role="status"
      aria-label="판매자 권한을 확인하는 중이에요"
      className="grid w-full max-w-md justify-items-center gap-3 rounded-2xl border border-(--line) bg-white p-8"
    >
      <SkeletonBlock className="h-6 w-48" />
      <SkeletonBlock className="h-4 w-64" />
      <SkeletonBlock className="mt-2 h-10 w-36 rounded-xl" />
    </div>
  );
}
