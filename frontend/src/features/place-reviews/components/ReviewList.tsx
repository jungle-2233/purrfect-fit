import Link from "next/link";
import { PawIcon } from "@/components/icons";
import { places, url, type Entry } from "../samples";

export function Stars({ rating }: { rating: number }) {
  return <span role="img" aria-label={rating + "점"} className="text-lg tracking-[1px] text-[#df8819]">
    {"★".repeat(rating)}<span className="text-surface-border">{"★".repeat(5-rating)}</span>
  </span>;
}

export function ReviewList({ rows, personal = false }: { rows: Entry[]; personal?: boolean }) {
  if (!rows.length) return <div className="py-14 text-center text-foreground-muted">
    <PawIcon className="mx-auto mb-4 size-10 text-[#c8ada0]"/>
    <p className="font-bold">{personal ? "아직 작성한 업체 후기가 없어요" : "아직 후기가 없어요"}</p>
    <p className="mt-2 text-sm">이용을 마친 뒤 첫 후기를 남겨 보세요.</p>
  </div>;
  return <div className="divide-y divide-surface-border">
    {rows.map(row => <article key={row.kind + row.name + row.date + row.service} className="py-5">
      <div className="flex items-center gap-3">
        <div className={`grid size-11 shrink-0 place-items-center rounded-full ${row.kind === "hotel" ? "bg-[#eff0fe] text-[#62628e]" : "bg-[#ffeada] text-[#bb7047]"}`}>
          <PawIcon className="size-5"/>
        </div>
        <div className="min-w-0 flex-1">
          {personal ? <Link className="font-bold hover:underline" href={url(row.kind)}>{places[row.kind].name} ›</Link>
            : <strong>{row.name} 보호자 {row.mine && <span className="ml-1 rounded-md bg-safe-soft px-2 py-1 text-xs text-safe">내 후기</span>}</strong>}
          <div className="text-xs text-foreground-muted">{row.service}</div>
        </div>
        <div className="text-right"><Stars rating={row.rating}/><p className="text-xs text-foreground-muted">{row.date}</p></div>
      </div>
      <p className="mt-3 whitespace-pre-wrap text-[15px] leading-7 [overflow-wrap:anywhere]">{row.body}</p>
    </article>)}
  </div>;
}
