import { COAT_LENGTHS, type CoatLength } from "@/entities/pet/coatModels";

interface CoatPickerProps {
  coat: CoatLength;
  onPick: (length: CoatLength) => void;
}

/** 내 강아지의 털 길이 고르기 */
export function CoatPicker({ coat, onPick }: CoatPickerProps) {
  return (
    <div role="group" aria-label="털 길이" className="shadow-pawfit-sm flex h-[30px] items-center rounded-full bg-white/60 backdrop-blur-sm p-[3px]">
      <span className="pl-2 pr-1 text-[11px] font-medium text-foreground-muted">털</span>
      {COAT_LENGTHS.map(({ length, label }) => (
        <button
          key={length}
          type="button"
          aria-pressed={coat === length}
          onClick={() => onPick(length)}
          className={`h-full whitespace-nowrap rounded-full px-[9px] text-[12px] font-bold transition ${
            coat === length ? "bg-brand text-white" : "text-foreground-muted hover:text-brand"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
