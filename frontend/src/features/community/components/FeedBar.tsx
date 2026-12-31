import { SegmentedControl } from "@/components/SegmentedControl";
import type { FeedView } from "../types";

type Filter = Omit<FeedView, "query">;
type Props = { view: Filter; tabs: FeedView["who"][]; onChange: (filter: Filter) => void };

const LABELS = { all: "전체", similar: "비슷한 친구", saved: "저장한 사진" };
const SORTS: { value: "latest" | "popular"; label: string }[] = [{ value: "latest", label: "최신순" }, { value: "popular", label: "인기순" }];

/** 누구의 글을 볼지 고르는 탭과 순서를 바꾸는 토글 */
export function FeedBar({ view, tabs, onChange }: Props) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-surface-border">
      <div role="group" aria-label="볼 글" className="flex gap-5">
        {tabs.map((who) => (
          <button key={who} type="button" aria-pressed={view.who === who} onClick={() => onChange({ ...view, who })}
            className="-mb-px min-h-12 cursor-pointer border-b-2 border-transparent text-[15px] font-bold text-foreground-muted hover:text-foreground aria-pressed:border-brand aria-pressed:text-foreground">
            {LABELS[who]}
          </button>
        ))}
      </div>
      <div className="my-2 ml-auto w-[150px] [--field:white] [--line:var(--surface-border)] [--sub:var(--foreground-muted)]">
        <SegmentedControl name="feed-sort" label="글 순서" options={SORTS} value={view.sort === "popular" ? "popular" : "latest"} onChange={(sort) => onChange({ ...view, sort })} />
      </div>
    </div>
  );
}
