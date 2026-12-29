import { useWeightFollowUp } from "../hooks/useWeightFollowUp";

export function WeightFollowUp({ petId, onAskWeight, children }: {
  petId?: string | null;
  onAskWeight: () => void;
  children: React.ReactNode;
}) {
  const question = useWeightFollowUp(petId);
  if (!question) return children;
  return (
    <div className="text-foreground">
      <h1 role="status" className="text-balance break-keep text-[24px] font-bold leading-[1.32] tracking-[-0.035em] lg:text-[26px]">{question.text}</h1>
      <div className="mt-4 flex flex-wrap gap-2 text-sm font-bold">
        <button type="button" onClick={onAskWeight} className="rounded-full bg-brand px-4 py-3 text-white">
          몸무게 알려주기
        </button>
        <button type="button" onClick={question.later} className="rounded-full bg-white/70 px-3 py-3 text-foreground-muted hover:bg-surface-muted">
          나중에
        </button>
      </div>
    </div>
  );
}
