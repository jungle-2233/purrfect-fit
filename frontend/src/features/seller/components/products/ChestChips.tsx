import { hasSizes, missingCells, partsOf, toGirth, type Chest } from "../../productForm";
import type { SizeRow } from "../../productTypes";
import { Chip } from "../place/fields";

const CHOICES = [
  { value: "girth", label: "가슴둘레" },
  { value: "flat", label: "펼쳐서 잰 단면" },
  { value: "none", label: "판초라서 가슴 치수가 없어요" },
] as const;

/** 가슴을 둘레로 적는지, 단면으로 적는지 고른다. 단면이면 저장할 둘레를 미리 보여 준다. */
export function ChestChips({ value, onChange }: { value: Chest; onChange: (value: Chest) => void }) {
  return (
    <fieldset className="mb-4">
      <legend className="mb-2 text-sm font-bold">가슴은 어떻게 쟀나요?</legend>
      <div className="flex flex-wrap gap-2">
        {CHOICES.map((choice) => <Chip key={choice.value} isOn={value === choice.value} onClick={() => onChange(choice.value)}>{choice.label}</Chip>)}
      </div>
      {value === "flat" && <p className="mt-2 text-xs text-(--sub)">옷을 펼쳐 놓고 잰 폭을 적으면 2배로 바꿔 가슴둘레로 저장해요.</p>}
    </fieldset>
  );
}

/** 저장될 가슴둘레와 적다 만 칸을 알려 준다. 저장을 막지는 않는다. */
export function SizeNotes({ rows, chest }: { rows: SizeRow[]; chest: Chest }) {
  const girths = chest === "flat" ? rows.flatMap((row) => (toGirth(row.chest) ? [`${row.label} ${toGirth(row.chest)}cm`] : [])) : [];
  const missing = hasSizes(rows, partsOf(false, chest)) ? missingCells(rows, chest) : [];
  return (
    <div aria-live="polite" className="grid gap-1 text-xs leading-5 text-(--sub)">
      {girths.length > 0 && <p>저장되는 가슴둘레: {girths.join(", ")}</p>}
      {missing.length > 0 && <p>비어 있는 칸: {missing.join(", ")}. 이대로 저장하면 사이즈 추천이 &quot;모름&quot;으로 나올 수 있어요.</p>}
    </div>
  );
}
