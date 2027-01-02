export function DashboardError({ title, error, onRetry }: { title: string; error: string; onRetry: () => void }) {
  return (
    <section role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-(--line) bg-white p-6">
      <h2 className="text-lg font-bold text-(--danger)">{title}</h2>
      <p className="text-sm text-(--sub)">{error}</p>
      <button type="button" onClick={onRetry} className="cursor-pointer rounded-xl bg-(--brand) px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-hover">
        다시 시도
      </button>
    </section>
  );
}
