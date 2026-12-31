/** 바로 골라도 되는 추천 상품. 확인이 필요한 상품(CheckGroup)과 제목 색으로 구분한다. */
export function RecommendedGroup({ count, children }: { count: number; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-[15px] font-bold text-safe">
        <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="m2.5 8.5 3.6 3.4L13.6 4" />
        </svg>
        추천 상품 {count}
      </h3>
      <ul aria-label="추천 상품" className="space-y-2.5">{children}</ul>
    </section>
  );
}
