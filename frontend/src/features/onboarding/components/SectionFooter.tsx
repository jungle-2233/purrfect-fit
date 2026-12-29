interface SectionFooterProps {
  id: string;
  error: string | null;
  isLast: boolean;
  isBusy: boolean;
  onNext: () => void;
}

/** 항목 아래의 빠진 것 안내와 다음 단추. id는 입력칸이 안내를 가리킬 때 쓴다. */
export function SectionFooter({ id, error, isLast, isBusy, onNext }: SectionFooterProps) {
  return (
    <div className="mt-[18px] flex items-center justify-between gap-3">
      <p id={id} role="alert" className="text-[13px] font-semibold text-danger">
        {error}
      </p>
      <button
        type="button"
        onClick={onNext}
        disabled={isBusy}
        className="h-[38px] shrink-0 cursor-pointer rounded-full bg-foreground px-[18px] text-[13px] font-bold text-white transition hover:bg-brand disabled:opacity-60"
      >
        {isLast ? "완료하기" : "다음 항목 ›"}
      </button>
    </div>
  );
}
