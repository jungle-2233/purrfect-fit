type Props = { score: string; counts: number[]; total: number };

export function ReviewRating({ score, counts, total }: Props) {
  if (!total) return null;
  return <div className="mb-5 flex items-center gap-3 rounded-2xl bg-surface px-5 py-4 md:gap-10">
  <div className="text-center"><strong className="text-3xl"><span className="text-[#df8819]">★</span> {score}</strong><p className="mt-1 text-xs text-foreground-muted">평균 별점</p></div>
  <div className="min-w-0 flex-1">{[5,4,3,2,1].map((n, index) => {
    const count = counts[index];
    return <div key={n} className="flex items-center gap-2 text-xs leading-5"><span>{n}점</span>
      <div className="h-1.5 flex-1 rounded-full bg-surface-border"><div className="h-full rounded-full bg-[#e9a03b]" style={{width: count/total*100+"%"}}/></div>{count}</div>;
  })}</div>
</div>;
}
