import type { Basis } from "../../productForm";
import { Chip } from "../place/fields";

const CHOICES = [
  { value: "garment", label: "옷을 잰 치수" },
  { value: "body", label: "강아지 몸 치수" },
  { value: "unknown", label: "모르겠어요" },
] as const;

const NOTES = {
  garment: "28~32처럼 범위로 적으면 작은 값으로 저장해요.",
  body: "이 옷이 맞는 강아지의 몸 치수로 저장해요.",
  unknown: "비워 두고 저장해요. 보호자에게는 사이즈 추천이 \"모름\"으로 나와요.",
};

export function BasisChips({ value, onChange }: { value: Basis; onChange: (value: Basis) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold">무엇을 잰 치수인가요?</legend>
      <div className="flex flex-wrap gap-2">
        {CHOICES.map((choice) => (
          <Chip key={choice.value} isOn={value === choice.value} onClick={() => onChange(choice.value)}>{choice.label}</Chip>
        ))}
      </div>
      <p aria-live="polite" className="mt-2 min-h-5 text-xs text-(--sub)">{value && NOTES[value]}</p>
    </fieldset>
  );
}
