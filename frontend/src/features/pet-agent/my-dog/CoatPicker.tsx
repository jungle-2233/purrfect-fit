import { COAT_LENGTHS, type CoatLength } from "@/entities/pet/coatModels";

interface CoatPickerProps {
  coat: CoatLength;
  onPick: (length: CoatLength) => void;
}

/** 내 강아지의 털 길이 고르기. 강아지 오른쪽에 세로로 놓는다. */
export function CoatPicker({ coat, onPick }: CoatPickerProps) {
  return (
    <div role="group" aria-label="털 길이" className="shadow-pawfit-sm absolute right-0 top-2 z-10 flex lg:top-1/2 lg:-translate-y-1/2 flex-col items-stretch gap-0.5 rounded-[14px] bg-surface p-1">
      <span className="py-0.5 text-center text-[11px] font-medium text-foreground-muted">털</span>
      {COAT_LENGTHS.map(({ length, label }) => (
        <button
          key={length}
          type="button"
          aria-pressed={coat === length}
          onClick={() => onPick(length)}
          className={`h-[28px] whitespace-nowrap rounded-[10px] px-2 text-[11px] font-bold transition ${
            coat === length ? "bg-brand text-white" : "text-foreground-muted hover:text-brand"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
