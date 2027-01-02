import type { Basis } from "../../productForm";
import type { MeasureType } from "../../productTypes";
import { Chip } from "../place/fields";

const VALUES = ["garment", "body", "unknown"] as const;

const CLOTHES = {
  garment: { label: "옷을 잰 치수", note: "28~32처럼 범위로 적으면 작은 값으로 저장해요." },
  body: { label: "강아지 몸 치수", note: "이 옷이 맞는 강아지의 몸 치수로 저장해요." },
  unknown: { label: "모르겠어요", note: "비워 두고 저장해요. 보호자에게는 사이즈 추천이 \"모름\"으로 나와요." },
};
const SHOES = {
  garment: { label: "신발을 잰 치수", note: "4~5처럼 범위로 적으면 작은 값으로 저장해요." },
  body: { label: "강아지 발 치수", note: "이 신발이 맞는 강아지의 발 치수로 저장해요." },
  unknown: { label: "모르겠어요", note: "비워 두고 저장해요." },
};
const choicesOf = (isShoes: boolean) => (isShoes ? SHOES : CLOTHES);
export const basisLabel = (value: MeasureType, isShoes: boolean) => choicesOf(isShoes)[value].label;

export function BasisChips({ isShoes, value, onChange }: { isShoes: boolean; value: Basis; onChange: (value: Basis) => void }) {
  const choices = choicesOf(isShoes);
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold">무엇을 잰 치수인가요?</legend>
      <div className="flex flex-wrap gap-2">
        {VALUES.map((choice) => (
          <Chip key={choice} isOn={value === choice} onClick={() => onChange(choice)}>{choices[choice].label}</Chip>
        ))}
      </div>
      <p aria-live="polite" className="mt-2 min-h-5 text-xs text-(--sub)">{value && choices[value].note}</p>
    </fieldset>
  );
}
