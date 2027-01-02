import { Card } from "@/components/Card";
import type { ResolvedCorrection } from "../../correctionsApi";

const STATUS = { approved: "제안대로 바꿈", modified: "고쳐서 바꿈", rejected: "그대로 둠" };
const day = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" });

export function ResolvedCard({ items }: { items: ResolvedCorrection[] }) {
  if (items.length === 0) return null;
  return (
    <Card title="처리한 제안">
      <ul className="divide-y divide-(--line)">
        {items.map(({ correctionId, productName, sizeLabel, status, before, after, resolvedAt }) => (
          <li key={correctionId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3 text-sm">
            <div className="min-w-0">
              <p className="font-bold break-words">{productName}{sizeLabel && ` · ${sizeLabel}`}</p>
              {status !== "rejected" && <p className="mt-1 text-xs text-(--sub)">{before} → {after}</p>}
            </div>
            <span className="text-xs text-(--sub)">{STATUS[status]}{resolvedAt && ` · ${day.format(new Date(resolvedAt))}`}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
