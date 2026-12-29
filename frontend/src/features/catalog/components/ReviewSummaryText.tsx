import { conflictTexts } from "@/entities/review/reviewSummary";
import type { ReviewSummary, SummarySentence } from "@/entities/review/types";

function Sentences({ title, items }: { title: string; items: SummarySentence[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className="font-bold text-safe">{title}</h4>
      <ul className="mt-1 space-y-1">
        {items.map(({ text, reviewIds }) => (
          <li key={text}>
            {text} <span className="text-xs text-foreground-muted">후기 {reviewIds.length}개</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 비슷한 아이들의 후기를 AI가 요약한 글과, 고른 답과 다르게 쓴 말. 보여 줄 것이 없으면 그리지 않는다. */
export function ReviewSummaryText({ summary, isWriting }: { summary: ReviewSummary; isWriting: boolean }) {
  const { pros, cons, sizeOpinion } = summary;
  const conflicts = conflictTexts(summary.conflicts);
  if (!isWriting && !pros && !conflicts.length) return null;
  return (
    <div className="mb-4 space-y-3 rounded-xl border border-surface-border p-4 text-sm">
      <h3 className="font-bold">
        비슷한 아이들의 후기 요약 <span className="text-xs font-normal text-foreground-muted">AI가 후기 글을 읽고 썼어요</span>
      </h3>
      <p role="status" className={isWriting ? "text-foreground-muted" : "sr-only"}>{isWriting ? "후기를 요약하고 있어요." : ""}</p>
      <Sentences title="좋았어요" items={pros ?? []} />
      <Sentences title="아쉬웠어요" items={cons ?? []} />
      {sizeOpinion && <p><b>사이즈</b> {sizeOpinion}</p>}
      {conflicts.length > 0 && (
        <ul className="space-y-1 text-foreground-muted">
          {conflicts.map(({ reviewId, text }) => <li key={`${reviewId}${text}`}>{text}</li>)}
        </ul>
      )}
    </div>
  );
}
